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
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { formatINR } from "@/lib/money";
import { hasPermission } from "@/lib/rbac";
import { buildCustomerWhatsAppAlertUrl } from "@/lib/notifications";
import type { DeliveryOrder, SafeUser, StoreBranch } from "@/types/domain";
import { LiveDeliveryMapModal } from "@/components/LiveDeliveryMapModal";
import { RiderNavigationMap } from "@/components/RiderNavigationMap";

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
    action: "assign" | "accept" | "reject" | "advance" | "deliver" | "fail";
    deliveryPersonId?: string;
    nextStatus?: string;
    otp?: string;
    collectedMethod?: "cash" | "upi";
    reason?: string;
  }) => {
    setMessage("");
    const res = await fetch("/api/delivery/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error || "Action failed");
      return;
    }
    if (
      (payload.action === "deliver" || payload.action === "fail") &&
      sharingOrderId === payload.orderId
    ) {
      stopLiveSharing();
    }
    if (payload.action === "accept" && isRider) {
      startLiveSharing(payload.orderId);
    }
    const baseMsg = `Order ${data.order.orderNumber} updated to "${data.order.status.replace(
      /_/g,
      " "
    )}".`;
    setMessage(
      data.emailNotification?.message
        ? `${baseMsg} ${data.emailNotification.message}`
        : baseMsg
    );
    await loadDeliveryOrders();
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
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            {isRider ? "Delivery Rider Console" : "Delivery Dispatch & Tracking"}
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm">
            {isRider
              ? `Signed in as ${user?.name}${
                  user?.vehicleNumber ? ` · Vehicle ${user.vehicleNumber}` : ""
                } · Live GPS is shared only while an order is active`
              : "Assign delivery personnel, monitor live GPS tracking & COD reconciliation"}
          </p>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">
          {message}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Active Orders</div>
          <div className="mt-1 text-lg font-bold text-slate-900">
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
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Completed</div>
          <div className="mt-1 text-lg font-bold text-emerald-700">
            {deliveredOrders.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            {isRider ? "Rider Earnings" : "Active Riders"}
          </div>
          <div className="mt-1 flex items-center gap-1 text-lg font-bold text-teal-700">
            {isRider ? formatINR(totalEarningsPaise) : riders.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Cash Collected (COD)</div>
          <div className="mt-1 flex items-center gap-1 text-lg font-bold text-slate-900">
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
            const mapQuery = ord.customerLocation
              ? `${ord.customerLocation.latitude},${ord.customerLocation.longitude}`
              : ord.deliveryAddress;

            return (
              <div
                key={ord.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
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
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                        ZIP {ord.deliveryZipcode}
                      </span>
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
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                          mapQuery
                        )}`}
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
                            className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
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
                          onClick={() => runAction({ orderId: ord.id, action: "accept" })}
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
                      <button
                        type="button"
                        onClick={() =>
                          runAction({
                            orderId: ord.id,
                            action: "advance",
                            nextStatus: "out_for_delivery",
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-blue-700 px-3 py-2 font-semibold text-white"
                      >
                        <Truck className="h-3.5 w-3.5" /> Start Out for Delivery
                      </button>
                    )}

                    {(isRider || canExecute) &&
                      (ord.status === "picked_up" ||
                        ord.status === "out_for_delivery") && (
                        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="relative flex-1">
                              <KeyRound className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                              <input
                                type="text"
                                maxLength={4}
                                placeholder="Customer 4-digit OTP"
                                value={otpInputs[ord.id] || ""}
                                onChange={(e) =>
                                  setOtpInputs((prev) => ({
                                    ...prev,
                                    [ord.id]: e.target.value,
                                  }))
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-2 pl-8 font-mono text-xs font-bold"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                runAction({
                                  orderId: ord.id,
                                  action: "deliver",
                                  otp: otpInputs[ord.id] || "",
                                  collectedMethod:
                                    ord.paymentMethod === "upi_on_delivery"
                                      ? "upi"
                                      : "cash",
                                })
                              }
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                            >
                              Verify OTP &amp; Deliver
                            </button>
                          </div>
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
