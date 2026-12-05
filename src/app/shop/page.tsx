"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ShoppingBag,
  Search,
  Plus,
  Minus,
  MapPin,
  PackageCheck,
  Clock,
  KeyRound,
  XCircle,
  LocateFixed,
  Navigation,
  CheckCircle2,
  AlertTriangle,
  Map as MapIcon,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { formatINR } from "@/lib/money";
import type { Category, DeliveryOrder, StoreBranch } from "@/types/domain";
import { MapLocationPickerModal } from "@/components/MapLocationPickerModal";
import { LiveDeliveryMapModal } from "@/components/LiveDeliveryMapModal";

interface StorefrontProduct {
  id: string;
  name: string;
  brand: string;
  categoryId: string;
  categoryName: string;
  sellingPricePaise: number;
  mrpPaise: number;
  unit: string;
  gstRatePercent: number;
  stockQuantity: number;
}

export default function CustomerShopPage() {
  const { user, activeStoreId, setActiveStoreId } = useAppStore();
  const [tab, setTab] = useState<"browse" | "orders">("browse");
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [branches, setBranches] = useState<StoreBranch[]>([]);
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [deliveryAddress, setDeliveryAddress] = useState(
    "14, 7th Cross, Indiranagar, Bengaluru"
  );
  const [deliveryZipcode, setDeliveryZipcode] = useState("560038");
  const [customerLocation, setCustomerLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [locationHint, setLocationHint] = useState("");
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [trackingOrder, setTrackingOrder] = useState<DeliveryOrder | null>(null);

  const [deliveryInstructions, setDeliveryInstructions] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<
    "cod" | "upi_on_delivery" | "prepaid_online"
  >("cod");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadStorefront = async () => {
    const storeParam = activeStoreId ? `?storeId=${encodeURIComponent(activeStoreId)}` : "";
    const [prodRes, ordRes] = await Promise.all([
      fetch(`/api/storefront/products${storeParam}`, { cache: "no-store" }),
      fetch("/api/storefront/orders", { cache: "no-store" }),
    ]);
    if (prodRes.ok) {
      const p = await prodRes.json();
      setProducts(p.products ?? []);
      setCategories(p.categories ?? []);
      setBranches(p.branches ?? []);
    }
    if (ordRes.ok) {
      const o = await ordRes.json();
      setOrders(o.orders ?? []);
    }
  };

  useEffect(() => {
    loadStorefront();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreId]);

  // Periodically refresh orders on My Orders tab to display live rider GPS updates
  useEffect(() => {
    if (tab !== "orders") return;
    const timer = setInterval(() => {
      fetch("/api/storefront/orders", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.orders) setOrders(d.orders);
        })
        .catch(() => {});
    }, 10000);
    return () => clearInterval(timer);
  }, [tab]);

  const currentBranch = useMemo(
    () => branches.find((b) => b.id === activeStoreId) ?? branches[0] ?? null,
    [branches, activeStoreId]
  );

  const activeZipcodes = useMemo(
    () => (currentBranch?.serviceableZipcodes ?? []).filter((z) => z.isActive),
    [currentBranch]
  );

  const matchedZipcode = useMemo(
    () => activeZipcodes.find((z) => z.code === deliveryZipcode.trim()),
    [activeZipcodes, deliveryZipcode]
  );

  const isZipServiceable = useMemo(() => {
    if (!currentBranch) return true;
    if (!currentBranch.restrictDeliveryToZipcodes) return true;
    return Boolean(matchedZipcode);
  }, [currentBranch, matchedZipcode]);

  const handleDetectLiveLocation = () => {
    if (!("geolocation" in navigator)) {
      setLocationHint("Geolocation is not supported by your browser.");
      return;
    }
    setDetectingLocation(true);
    setLocationHint("Detecting your live GPS coordinates…");

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setCustomerLocation({ latitude: lat, longitude: lon });

        try {
          const res = await fetch(
            `/api/location/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
          );
          if (res.ok) {
            const data = await res.json();
            if (data.address) setDeliveryAddress(data.address);
            if (data.zipcode && /^\d{5,6}$/.test(data.zipcode)) {
              setDeliveryZipcode(data.zipcode);
              setLocationHint(
                `Live location detected (${lat.toFixed(4)}, ${lon.toFixed(4)}) · Zipcode ${data.zipcode}`
              );
            } else {
              setLocationHint(
                `GPS detected (${lat.toFixed(4)}, ${lon.toFixed(4)}). Confirm your 6-digit delivery zipcode below.`
              );
            }
          }
        } catch {
          setLocationHint(
            `GPS detected (${lat.toFixed(4)}, ${lon.toFixed(4)}). Confirm your zipcode below.`
          );
        } finally {
          setDetectingLocation(false);
        }
      },
      (err) => {
        setDetectingLocation(false);
        setLocationHint(
          err.code === err.PERMISSION_DENIED
            ? "Location permission denied. Please enter your address and zipcode manually."
            : "Could not detect GPS location. Enter your address and zipcode manually."
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => (selectedCategory ? p.categoryId === selectedCategory : true))
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q)
        );
      });
  }, [products, selectedCategory, search]);

  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([productId, qty]) => {
        const product = products.find((p) => p.id === productId);
        return product ? { product, qty } : null;
      })
      .filter((x): x is { product: StorefrontProduct; qty: number } => Boolean(x));
  }, [cart, products]);

  const subtotalPaise = cartItems.reduce(
    (sum, item) => sum + item.product.sellingPricePaise * item.qty,
    0
  );
  const baseZipCharge = matchedZipcode?.deliveryChargePaise ?? 2500;
  const deliveryChargePaise =
    subtotalPaise === 0 || subtotalPaise >= 50000 ? 0 : baseZipCharge;
  const grandTotalPaise = subtotalPaise + deliveryChargePaise;

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartItems.length === 0) return;
    setSubmitting(true);
    setMessage("");
    try {
      const res = await fetch("/api/storefront/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: activeStoreId || branches[0]?.id,
          deliveryAddress,
          deliveryZipcode: deliveryZipcode.trim(),
          customerLocation: customerLocation ?? undefined,
          deliveryInstructions,
          paymentMethod,
          items: cartItems.map((c) => ({
            productId: c.product.id,
            quantity: c.qty,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error || "Could not place order");
        return;
      }
      setCart({});
      setDeliveryInstructions("");
      setTab("orders");
      setMessage(
        `Order ${data.order.orderNumber} placed for ${data.order.deliveryZipcode}! Share OTP ${data.order.deliveryOtp} with the delivery rider.`
      );
      await loadStorefront();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    const res = await fetch("/api/storefront/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId, reason: "Cancelled by customer" }),
    });
    if (res.ok) {
      setMessage("Order cancelled and stock restored.");
      await loadStorefront();
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            KiranaPro Online Storefront
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm">
            Welcome {user?.name} · Live location detection &amp; pincode-verified grocery delivery
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {branches.length > 1 && (
            <select
              value={activeStoreId}
              onChange={(e) => setActiveStoreId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setTab("browse")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                tab === "browse" ? "bg-teal-700 text-white" : "text-slate-600"
              }`}
            >
              Shop Groceries
            </button>
            <button
              type="button"
              onClick={() => setTab("orders")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                tab === "orders" ? "bg-teal-700 text-white" : "text-slate-600"
              }`}
            >
              My Orders ({orders.length})
            </button>
          </div>
        </div>
      </div>

      {/* Live Zipcode Availability Strip */}
      {currentBranch && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="h-4 w-4 text-teal-700" />
            <span className="font-semibold text-slate-700">
              {currentBranch.name} delivers to zipcodes:
            </span>
            {activeZipcodes.length === 0 ? (
              <span className="text-amber-700">
                {currentBranch.restrictDeliveryToZipcodes
                  ? "No active delivery zipcodes configured yet"
                  : "All nearby zipcodes"}
              </span>
            ) : (
              activeZipcodes.map((z) => (
                <button
                  key={z.code}
                  type="button"
                  onClick={() => setDeliveryZipcode(z.code)}
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold transition ${
                    deliveryZipcode === z.code
                      ? "bg-teal-700 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {z.code} ({z.areaName})
                </button>
              ))
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMapPicker(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
            >
              <MapIcon className="h-3.5 w-3.5" />
              Set on Map
            </button>
            <button
              type="button"
              onClick={handleDetectLiveLocation}
              disabled={detectingLocation}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-50 px-3 py-1.5 font-semibold text-teal-800 ring-1 ring-teal-700/20 hover:bg-teal-100"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              {detectingLocation ? "Detecting…" : "Detect Live Location"}
            </button>
          </div>
        </div>
      )}

      {message && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">
          {message}
        </div>
      )}

      {tab === "browse" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            <div className="relative">
              <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search atta, milk, oil, biscuits, tea…"
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3 pl-9 text-sm outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory("")}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                  selectedCategory === ""
                    ? "bg-teal-700 text-white"
                    : "border border-slate-200 bg-white text-slate-600"
                }`}
              >
                All
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCategory(c.id)}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    selectedCategory === c.id
                      ? "bg-teal-700 text-white"
                      : "border border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {filteredProducts.map((p) => {
                const qtyInCart = cart[p.id] ?? 0;
                const out = p.stockQuantity <= 0;
                return (
                  <div
                    key={p.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs"
                  >
                    <div>
                      <div className="text-[11px] font-semibold text-teal-700">
                        {p.brand}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-xs font-bold text-slate-900">
                        {p.name}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {out ? "Out of stock" : `${p.stockQuantity} ${p.unit} available`}
                      </div>
                    </div>

                    <div className="mt-3">
                      <div className="mb-2 flex items-baseline gap-1.5">
                        <span className="text-sm font-bold text-slate-900">
                          {formatINR(p.sellingPricePaise)}
                        </span>
                        {p.mrpPaise > p.sellingPricePaise && (
                          <span className="text-[11px] text-slate-400 line-through">
                            {formatINR(p.mrpPaise)}
                          </span>
                        )}
                      </div>

                      {qtyInCart === 0 ? (
                        <button
                          type="button"
                          disabled={out}
                          onClick={() =>
                            setCart((prev) => ({ ...prev, [p.id]: 1 }))
                          }
                          className="flex w-full items-center justify-center gap-1 rounded-xl bg-teal-700 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add to Cart
                        </button>
                      ) : (
                        <div className="flex items-center justify-between rounded-xl border border-teal-600 bg-teal-50 px-2 py-1">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) => ({
                                ...prev,
                                [p.id]: Math.max(0, qtyInCart - 1),
                              }))
                            }
                            className="p-1 text-teal-800"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="text-xs font-bold text-teal-900">
                            {qtyInCart}
                          </span>
                          <button
                            type="button"
                            disabled={qtyInCart >= p.stockQuantity}
                            onClick={() =>
                              setCart((prev) => ({
                                ...prev,
                                [p.id]: qtyInCart + 1,
                              }))
                            }
                            className="p-1 text-teal-800 disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Checkout Cart */}
          <form
            onSubmit={handlePlaceOrder}
            className="h-fit space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-teal-700" />
                <h2 className="text-sm font-bold text-slate-900">
                  Your Basket ({cartItems.reduce((a, c) => a + c.qty, 0)})
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMapPicker(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:underline"
                >
                  <MapIcon className="h-3 w-3" />
                  Set on Map
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={handleDetectLiveLocation}
                  disabled={detectingLocation}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                >
                  <LocateFixed className="h-3 w-3" />
                  {detectingLocation ? "Locating…" : "Use GPS"}
                </button>
              </div>
            </div>

            {cartItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Add items from the catalog to place a delivery order.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                {cartItems.map(({ product, qty }) => (
                  <div
                    key={product.id}
                    className="flex items-center justify-between border-b border-slate-100 pb-1.5"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate font-semibold text-slate-800">
                        {product.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {qty} × {formatINR(product.sellingPricePaise)}
                      </div>
                    </div>
                    <span className="font-bold text-slate-900">
                      {formatINR(product.sellingPricePaise * qty)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 text-xs">
              {locationHint && (
                <div className="rounded-xl bg-blue-50 px-3 py-2 text-[11px] text-blue-800">
                  {locationHint}
                </div>
              )}

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Delivery Zipcode / Pincode
                </label>
                <input
                  required
                  maxLength={6}
                  value={deliveryZipcode}
                  onChange={(e) => setDeliveryZipcode(e.target.value)}
                  placeholder="560038"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs font-bold"
                />
                {deliveryZipcode.trim().length >= 5 && (
                  <div
                    className={`mt-1 flex items-center gap-1 text-[11px] font-semibold ${
                      isZipServiceable ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {isZipServiceable ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Delivery available in {deliveryZipcode}
                        {matchedZipcode ? ` (${matchedZipcode.areaName})` : ""}
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Not serviceable in {deliveryZipcode}. Available:{" "}
                        {activeZipcodes.map((z) => z.code).join(", ") || "None"}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 font-semibold text-slate-700">
                  <MapPin className="h-3.5 w-3.5 text-teal-700" /> Delivery Address
                </label>
                <textarea
                  required
                  rows={2}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Delivery Instructions (optional)
                </label>
                <input
                  value={deliveryInstructions}
                  onChange={(e) => setDeliveryInstructions(e.target.value)}
                  placeholder="Call on arrival / leave with security"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Payment Option
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as typeof paymentMethod)
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                >
                  <option value="cod">Cash on Delivery (COD)</option>
                  <option value="upi_on_delivery">UPI on Delivery</option>
                  <option value="prepaid_online">Prepaid Online</option>
                </select>
              </div>
            </div>

            <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Items Subtotal</span>
                <span>{formatINR(subtotalPaise)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Delivery Charge (Free ≥ ₹500)</span>
                <span>{formatINR(deliveryChargePaise)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                <span>Total Payable</span>
                <span>{formatINR(grandTotalPaise)}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={cartItems.length === 0 || submitting || !isZipServiceable}
              className="w-full rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {!isZipServiceable
                ? "Zipcode Not Serviceable"
                : submitting
                ? "Placing Order…"
                : "Place Grocery Order"}
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
              You have not placed any online orders yet.
            </div>
          ) : (
            orders.map((ord) => (
              <div
                key={ord.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {ord.orderNumber}
                      </span>
                      <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold uppercase text-teal-800">
                        {ord.status.replace(/_/g, " ")}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                        ZIP {ord.deliveryZipcode}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {new Date(ord.createdAt).toLocaleString("en-IN")} ·{" "}
                      {ord.paymentMethod.replace(/_/g, " ").toUpperCase()}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {ord.status !== "delivered" && ord.status !== "cancelled" && (
                      <div className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs">
                        <KeyRound className="h-3.5 w-3.5 text-amber-700" />
                        <span className="text-amber-900">Delivery OTP:</span>
                        <strong className="font-mono text-sm text-amber-950">
                          {ord.deliveryOtp}
                        </strong>
                      </div>
                    )}
                    <div className="text-right text-sm font-bold text-slate-900">
                      {formatINR(ord.grandTotalPaise)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                  <div>
                    <div className="font-semibold text-slate-700">Items</div>
                    <ul className="mt-1 space-y-0.5 text-slate-600">
                      {ord.items.map((it, idx) => (
                        <li key={idx}>
                          {it.productName} × {it.quantity} — {formatINR(it.lineTotalPaise)}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-700">Delivery Info</div>
                    <p className="mt-1 text-slate-600">{ord.deliveryAddress}</p>
                    {ord.deliveryPersonName ? (
                      <p className="mt-1 flex items-center gap-1 font-medium text-teal-800">
                        <PackageCheck className="h-3.5 w-3.5" /> Rider:{" "}
                        {ord.deliveryPersonName} ({ord.deliveryPersonPhone})
                        {ord.vehicleNumber ? ` · ${ord.vehicleNumber}` : ""}
                      </p>
                    ) : (
                      <p className="mt-1 flex items-center gap-1 text-slate-500">
                        <Clock className="h-3.5 w-3.5" /> Awaiting rider assignment
                      </p>
                    )}

                    {(ord.liveLocation || ord.customerLocation) &&
                      ord.status !== "delivered" &&
                      ord.status !== "cancelled" && (
                        <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">
                              {ord.liveLocation
                                ? `Rider Live GPS (${ord.liveLocation.latitude.toFixed(4)}, ${ord.liveLocation.longitude.toFixed(4)})`
                                : `Pinned Dropoff (${ord.customerLocation?.latitude.toFixed(4)}, ${ord.customerLocation?.longitude.toFixed(4)})`}
                            </span>
                            <button
                              type="button"
                              onClick={() => setTrackingOrder(ord)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white"
                            >
                              <Navigation className="h-3 w-3" /> View on Map
                            </button>
                          </div>
                          {ord.liveLocation && (
                            <div className="mt-0.5 text-[10px] text-emerald-700">
                              Updated{" "}
                              {new Date(ord.liveLocation.updatedAt).toLocaleTimeString("en-IN")}
                            </div>
                          )}
                        </div>
                      )}

                    {ord.status === "placed" && (
                      <button
                        type="button"
                        onClick={() => handleCancelOrder(ord.id)}
                        className="mt-2 inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {showMapPicker && (
        <MapLocationPickerModal
          initialLat={customerLocation?.latitude ?? 12.9784}
          initialLon={customerLocation?.longitude ?? 77.6408}
          initialAddress={deliveryAddress}
          initialZipcode={deliveryZipcode}
          branchName={currentBranch?.name || "Store"}
          restrictDeliveryToZipcodes={currentBranch?.restrictDeliveryToZipcodes ?? true}
          serviceableZipcodes={currentBranch?.serviceableZipcodes ?? []}
          onConfirm={(sel) => {
            setCustomerLocation({ latitude: sel.latitude, longitude: sel.longitude });
            setDeliveryAddress(sel.address);
            if (sel.zipcode) setDeliveryZipcode(sel.zipcode);
            setLocationHint(
              `Map pin set (${sel.latitude.toFixed(4)}, ${sel.longitude.toFixed(4)})${
                sel.zipcode ? ` · Zipcode ${sel.zipcode}` : ""
              }`
            );
            setShowMapPicker(false);
          }}
          onClose={() => setShowMapPicker(false)}
        />
      )}

      {trackingOrder && (
        <LiveDeliveryMapModal
          orderNumber={trackingOrder.orderNumber}
          customerAddress={trackingOrder.deliveryAddress}
          customerLocation={trackingOrder.customerLocation}
          riderLocation={trackingOrder.liveLocation}
          riderName={trackingOrder.deliveryPersonName}
          onClose={() => setTrackingOrder(null)}
        />
      )}
    </div>
  );
}
