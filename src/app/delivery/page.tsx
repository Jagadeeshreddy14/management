"use client";

import { useEffect, useRef, useState } from "react";
import {
  Truck,
  Phone,
  MapPin,
  CheckCircle2,
  XCircle,
  Navigation,
  IndianRupee,
  KeyRound,
  LocateFixed,
  Map as MapIcon,
  MessageCircle,
  Camera,
  Image,
  LoaderCircle,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { formatINR } from "@/lib/money";
import { hasPermission } from "@/lib/rbac";
import { buildCustomerWhatsAppAlertUrl } from "@/lib/notifications";
import type { DeliveryOrder, SafeUser, StoreBranch } from "@/types/domain";
import { LiveDeliveryMapModal } from "@/components/LiveDeliveryMapModal";
import { RiderNavigationMap } from "@/components/RiderNavigationMap";

async function compressPickupImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose an image file for pickup proof");
  }

  const bitmap = await createImageBitmap(file);
  try {
    let maxDimension = 1280;
    let quality = 0.78;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const scale = Math.min(
        1,
        maxDimension / Math.max(bitmap.width, bitmap.height)
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the pickup photo");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
      const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
      const imageBytes = Math.floor((base64.length * 3) / 4) - padding;
      if (imageBytes <= 500_000) return dataUrl;

      if (quality > 0.5) {
        quality -= 0.1;
      } else {
        maxDimension = Math.round(maxDimension * 0.85);
        quality = 0.72;
      }
    }
    throw new Error("Photo is too large to upload. Please take another photo.");
  } finally {
    bitmap.close();
  }
}

function googleMapsDirectionsUrl(
  order: DeliveryOrder,
  store?: StoreBranch
): string {
  const destination = order.customerLocation
    ? `${order.customerLocation.latitude},${order.customerLocation.longitude}`
    : order.deliveryAddress;
  const params = new URLSearchParams({
    api: "1",
    destination,
    travelmode: "driving",
  });
  if (store) {
    const origin =
      store.latitude !== undefined && store.longitude !== undefined
        ? `${store.latitude},${store.longitude}`
        : store.address;
    if (origin) params.set("origin", origin);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export default function DeliveryPortalPage() {
  const { user } = useAppStore();
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [riders, setRiders] = useState<SafeUser[]>([]);
  const [stores, setStores] = useState<StoreBranch[]>([]);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [assignRiderByOrder, setAssignRiderByOrder] = useState<Record<string, string>>({});
  const [sharingOrderId, setSharingOrderId] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const [mapOrder, setMapOrder] = useState<DeliveryOrder | null>(null);
  const [message, setMessage] = useState("");
  const [uploadingProofForOrder, setUploadingProofForOrder] = useState<string | null>(null);

  const canAssign = user ? hasPermission(user.role, "delivery:assign") : false;
  const canExecute = user ? hasPermission(user.role, "delivery:execute") : false;
  const isRider = user?.role === "delivery_person";

  const loadDeliveryOrders = async () => {
    const res = await fetch("/api/delivery/orders", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setOrders(data.orders ?? []);
      setRiders(data.riders ?? []);
      if (data.stores) setStores(data.stores);
    }
  };

  useEffect(() => {
    loadDeliveryOrders();
    return () => {
      if (watchIdRef.current !== null && "geolocation" in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const stopLiveSharing = () => {
    if (watchIdRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setSharingOrderId(null);
  };

  const startLiveSharing = (orderId: string) => {
    if (!("geolocation" in navigator)) {
      setMessage("Geolocation is not supported on this device.");
      return;
    }
    stopLiveSharing();
    setSharingOrderId(orderId);
    setMessage("Live GPS sharing started for this active delivery.");

    const sendCoords = async (pos: GeolocationPosition) => {
      try {
        await fetch("/api/delivery/tracking", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: Math.round(pos.coords.accuracy),
          }),
        });
        await loadDeliveryOrders();
      } catch {
        // Ignore transient network drops while driving
      }
    };

    navigator.geolocation.getCurrentPosition(sendCoords, () => {
      setMessage("Location permission denied or GPS unavailable.");
      stopLiveSharing();
    });

    watchIdRef.current = navigator.geolocation.watchPosition(
      sendCoords,
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
  };

  const runAction = async (payload: {
    orderId: string;
    action:
      | "assign"
      | "accept"
      | "reject"
      | "advance"
      | "pickup_proof"
      | "arrived"
      | "deliver"
      | "fail";
    deliveryPersonId?: string;
    nextStatus?: string;
    otp?: string;
    collectedMethod?: "cash" | "upi";
    reason?: string;
    pickupProofImages?: string[];
  }) => {
    setMessage("");
    let res: Response;
    type DeliveryActionResponse = {
      order?: DeliveryOrder;
      emailNotification?: { message?: string };
      error?: string;
    };
    let data: DeliveryActionResponse | null;
    try {
      res = await fetch("/api/delivery/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      data = (await res.json().catch(() => null)) as DeliveryActionResponse | null;
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not connect to save the delivery update"
      );
      return false;
    }
    if (!res.ok) {
      setMessage(
        data?.error ||
          (res.status === 413
            ? "Pickup photos are too large. Choose fewer or smaller photos and try again."
            : `Action failed (${res.status}). Please try again.`)
      );
      return false;
    }
    if (!data?.order) {
      setMessage("The server did not confirm the delivery update. Please refresh and try again.");
      return false;
    }
    const updatedOrder = data.order;
    setOrders((current) =>
      current.map((order) =>
        order.id === updatedOrder.id ? { ...order, ...updatedOrder } : order
      )
    );
    if (
      (payload.action === "deliver" || payload.action === "fail") &&
      sharingOrderId === payload.orderId
    ) {
      stopLiveSharing();
    }
    if (payload.action === "accept" && isRider) {
      startLiveSharing(payload.orderId);
    }
    const baseMsg =
      payload.action === "pickup_proof"
        ? `Pickup photo proof saved for ${data.order.orderNumber}.`
        : payload.action === "arrived"
        ? `Customer notified that you arrived for ${data.order.orderNumber}.`
        : `Order ${data.order.orderNumber} updated to "${data.order.status.replace(
            /_/g,
            " "
          )}".`;
    setMessage(
      data.emailNotification?.message
        ? `${baseMsg} ${data.emailNotification.message}`
        : baseMsg
    );
    try {
      await loadDeliveryOrders();
    } catch (error) {
      console.warn("Delivery action succeeded, but order refresh failed", error);
    }
    return true;
  };

  const acceptOrderAndNavigate = async (order: DeliveryOrder) => {
    const mapsWindow = window.open("about:blank", "_blank");
    if (mapsWindow) mapsWindow.opener = null;
    try {
      const accepted = await runAction({ orderId: order.id, action: "accept" });
      if (!accepted) {
        mapsWindow?.close();
        return;
      }
      const store = stores.find((branch) => branch.id === order.storeId);
      const url = googleMapsDirectionsUrl(order, store);
      if (mapsWindow && !mapsWindow.closed) {
        mapsWindow.location.replace(url);
      } else {
        window.location.assign(url);
      }
    } catch (error) {
      mapsWindow?.close();
      setMessage(
        error instanceof Error ? error.message : "Could not open Google Maps navigation"
      );
    }
  };

  const uploadPickupProof = async (orderId: string, files: FileList | null) => {
    if (!files?.length) return;
    if (files.length > 3) {
      setMessage("Select no more than 3 pickup photos at a time.");
      return;
    }
    setUploadingProofForOrder(orderId);
    try {
      const images = await Promise.all(
        Array.from(files)
          .slice(0, 3)
          .map(compressPickupImage)
      );
      await runAction({
        orderId,
        action: "pickup_proof",
        pickupProofImages: images,
      });
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not prepare pickup photos"
      );
    } finally {
      setUploadingProofForOrder(null);
    }
  };

  const deliveredOrders = orders.filter((o) => o.status === "delivered");
  const totalEarningsPaise = deliveredOrders.reduce(
    (sum, o) => sum + o.deliveryEarningPaise,
    0
  );
  const codCollectedPaise = deliveredOrders
    .filter((o) => o.collectedMethod === "cash")
    .reduce((sum, o) => sum + o.grandTotalPaise, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
            <Truck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-700">
              Delivery operations
            </p>
            <h1 className="mt-0.5 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
              {isRider ? "My delivery route" : "Dispatch center"}
            </h1>
            <p className="mt-1 text-xs text-slate-500 sm:text-sm">
              {isRider
                ? `${user?.name}${user?.vehicleNumber ? ` · ${user.vehicleNumber}` : ""} · GPS is shared only during active trips`
                : "Assign riders, review pickup proof, and monitor delivery progress"}
            </p>
          </div>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">
          {message}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Active orders</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-950">
            {
              orders.filter(
                (o) =>
                  o.status !== "delivered" &&
                  o.status !== "cancelled" &&
                  o.status !== "failed"
              ).length
            }
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Completed</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700">
            {deliveredOrders.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">
            {isRider ? "Rider Earnings" : "Active Riders"}
          </div>
          <div className="mt-1 flex items-center gap-1 text-2xl font-extrabold text-teal-700">
            {isRider ? formatINR(totalEarningsPaise) : riders.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Cash collected (COD)</div>
          <div className="mt-1 flex items-center gap-1 text-2xl font-extrabold text-slate-950">
            <IndianRupee className="h-4 w-4 text-slate-500" />
            {(codCollectedPaise / 100).toFixed(2)}
          </div>
        </div>
      </div>

      {/* Orders List */}
      <div className="space-y-3">
        {orders.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
            No delivery orders found.
          </div>
        ) : (
          orders.map((ord) => {
            const isActiveTrip =
              ord.status === "assigned" ||
              ord.status === "picked_up" ||
              ord.status === "out_for_delivery";
            const store = stores.find((branch) => branch.id === ord.storeId);

            return (
              <div
                key={ord.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-emerald-200 hover:shadow-md sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Truck className="h-4 w-4 text-teal-700" />
                      <span className="text-sm font-bold text-slate-900">
                        {ord.orderNumber}
                      </span>
                      <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-teal-800">
                        {ord.status.replace(/_/g, " ")}
                      </span>
                      {ord.deliveryZipcode && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                          Postal code {ord.deliveryZipcode}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          ord.paymentCollected
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {ord.paymentCollected
                          ? `Paid${
                              ord.paymentTransactionId
                                ? ` · ${ord.paymentTransactionId}`
                                : ""
                            }`
                          : `Collect ${ord.paymentMethod.replace(/_/g, " ")}`}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      <strong>{ord.customerName}</strong> ·{" "}
                      <a
                        href={`tel:${ord.customerPhone}`}
                        className="inline-flex items-center gap-1 text-teal-700 underline"
                      >
                        <Phone className="h-3 w-3" /> {ord.customerPhone}
                      </a>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-sm font-bold text-slate-900">
                      {formatINR(ord.grandTotalPaise)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {ord.items.length} item(s)
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                  <div className="space-y-1">
                    <div className="flex items-start gap-1.5 text-slate-700">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                      <span>{ord.deliveryAddress}</span>
                    </div>
                    {ord.deliveryInstructions && (
                      <div className="text-[11px] italic text-slate-500">
                        Note: {ord.deliveryInstructions}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <a
                        href={googleMapsDirectionsUrl(ord, store)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Navigation className="h-3 w-3 text-teal-700" /> Google Maps
                      </a>

                      {(ord.customerLocation || ord.liveLocation) && (
                        <button
                          type="button"
                          onClick={() => setMapOrder(ord)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <MapIcon className="h-3 w-3 text-teal-700" /> View Map
                        </button>
                      )}

                      <a
                        href={buildCustomerWhatsAppAlertUrl(
                          ord,
                          "Pavan Traders",
                          stores.find((s) => s.id === ord.storeId)?.name
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3 w-3" /> WhatsApp Alert
                      </a>

                      {isRider && isActiveTrip && (
                        <button
                          type="button"
                          onClick={() =>
                            sharingOrderId === ord.id
                              ? stopLiveSharing()
                              : startLiveSharing(ord.id)
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                            sharingOrderId === ord.id
                              ? "bg-emerald-600 text-white"
                              : "border border-teal-200 bg-teal-50 text-teal-800"
                          }`}
                        >
                          <LocateFixed className="h-3 w-3" />
                          {sharingOrderId === ord.id
                            ? "Live GPS Active (Stop)"
                            : "Share Live Location"}
                        </button>
                      )}
                    </div>
                    {ord.liveLocation && (
                      <div className="mt-1 text-[11px] text-emerald-700">
                        Live GPS: {ord.liveLocation.latitude.toFixed(4)},{" "}
                        {ord.liveLocation.longitude.toFixed(4)} (
                        {new Date(ord.liveLocation.updatedAt).toLocaleTimeString("en-IN")})
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    {/* Owner / Manager assignment controls */}
                    {canAssign &&
                      ord.status !== "delivered" &&
                      ord.status !== "cancelled" && (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={
                              assignRiderByOrder[ord.id] ??
                              ord.deliveryPersonId ??
                              riders[0]?.id ??
                              ""
                            }
                            onChange={(e) =>
                              setAssignRiderByOrder((prev) => ({
                                ...prev,
                                [ord.id]: e.target.value,
                              }))
                            }
                            className="flex-1 rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
                          >
                            {riders.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name} ({r.vehicleNumber || r.phone})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!riders.length}
                            onClick={() =>
                              runAction({
                                orderId: ord.id,
                                action: "assign",
                                deliveryPersonId:
                                  assignRiderByOrder[ord.id] ??
                                  ord.deliveryPersonId ??
                                  riders[0]?.id,
                              })
                            }
                            className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {ord.deliveryPersonId ? "Reassign" : "Assign Rider"}
                          </button>
                        </div>
                      )}

                    {/* Delivery Rider Execution Controls */}
                    {(isRider || canExecute) && ord.status === "assigned" && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void acceptOrderAndNavigate(ord)}
                          className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Accept &amp; Pick Up
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runAction({
                              orderId: ord.id,
                              action: "reject",
                              reason: "Rider unavailable for this route",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Reject
                        </button>
                      </div>
                    )}

                    {(isRider || canExecute) && ord.status === "picked_up" && (
                      <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                        <div>
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                            <Camera className="h-4 w-4 text-amber-700" />
                            Pickup photo proof
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {ord.pickupProofCount ?? 0}/3 uploaded
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                            Take a clear photo of the packed order after pickup. At least one photo is required before starting the route.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100">
                            {uploadingProofForOrder === ord.id ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Image className="h-3.5 w-3.5" />
                            )}
                            {uploadingProofForOrder === ord.id
                              ? "Uploading photos…"
                              : ord.pickupProofCount
                              ? "Replace photos"
                              : "Add pickup photos"}
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              multiple
                              disabled={uploadingProofForOrder === ord.id}
                              onChange={(event) => {
                                void uploadPickupProof(ord.id, event.currentTarget.files);
                                event.currentTarget.value = "";
                              }}
                              className="sr-only"
                            />
                          </label>
                          <button
                            type="button"
                            disabled={!ord.pickupProofCount || uploadingProofForOrder === ord.id}
                            onClick={() =>
                              runAction({
                                orderId: ord.id,
                                action: "advance",
                                nextStatus: "out_for_delivery",
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Truck className="h-3.5 w-3.5" /> Start delivery
                          </button>
                        </div>
                        {!!ord.pickupProofCount && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {Array.from(
                              { length: Math.min(ord.pickupProofCount, 3) },
                              (_, index) => (
                                <img
                                  key={`${ord.id}-proof-${index}`}
                                  src={`/api/delivery/proofs?orderId=${encodeURIComponent(
                                    ord.id
                                  )}&index=${index}`}
                                  alt={`Pickup proof ${index + 1} for ${ord.orderNumber}`}
                                  className="h-16 w-16 rounded-lg border border-amber-200 bg-white object-cover"
                                />
                              )
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {(isRider || canExecute) &&
                      (ord.status === "picked_up" ||
                        ord.status === "out_for_delivery") && (
                        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                          {isRider && ord.status === "out_for_delivery" && (
                            ord.arrivalNotifiedAt ? (
                              <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-800">
                                <CheckCircle2 className="h-4 w-4" />
                                Customer notified that you arrived
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                                <MapPin className="h-4 w-4" />
                                Customer auto-notified within 10 m
                              </div>
                            )
                          )}
                          {ord.paymentMethod === "prepaid_online" ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <div className="relative min-w-[170px] flex-1">
                                <KeyRound className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  maxLength={4}
                                  placeholder="Customer 4-digit OTP"
                                  value={otpInputs[ord.id] || ""}
                                  onChange={(e) =>
                                    setOtpInputs((prev) => ({
                                      ...prev,
                                      [ord.id]: e.target.value.replace(/\D/g, "").slice(0, 4),
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-2 pl-8 font-mono text-xs font-bold"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  runAction({
                                    orderId: ord.id,
                                    action: "deliver",
                                    otp: otpInputs[ord.id] || "",
                                  })
                                }
                                className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                              >
                                Verify OTP &amp; complete
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                runAction({
                                  orderId: ord.id,
                                  action: "deliver",
                                  collectedMethod:
                                    ord.paymentMethod === "upi_on_delivery" ? "upi" : "cash",
                                })
                              }
                              className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              Mark delivered
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              runAction({
                                orderId: ord.id,
                                action: "fail",
                                reason: "Customer unreachable at doorstep",
                              })
                            }
                            className="text-[11px] font-semibold text-rose-700 underline"
                          >
                            Report Failed Delivery
                          </button>
                        </div>
                      )}
                  </div>
                </div>
                {/* Turn-by-turn Route Directions Map shown automatically after Rider Accepts */}
                {isRider &&
                  (ord.status === "picked_up" || ord.status === "out_for_delivery") && (
                    <div className="mt-4">
                      <RiderNavigationMap
                        order={ord}
                        store={stores.find((s) => s.id === ord.storeId)}
                      />
                    </div>
                  )}
              </div>
            );
          })
        )}
      </div>

      {mapOrder && (
        <LiveDeliveryMapModal
          orderNumber={mapOrder.orderNumber}
          customerAddress={mapOrder.deliveryAddress}
          customerLocation={mapOrder.customerLocation}
          riderLocation={mapOrder.liveLocation}
          riderName={mapOrder.deliveryPersonName}
          onClose={() => setMapOrder(null)}
        />
      )}
    </div>
  );
}
