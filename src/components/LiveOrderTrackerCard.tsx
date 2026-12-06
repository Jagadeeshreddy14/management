"use client";

import { useEffect, useRef, useState } from "react";
import {
  Phone,
  Truck,
  CheckCircle2,
  Clock,
  KeyRound,
  MapPin,
  Store,
} from "lucide-react";
import type LType from "leaflet";
import type { DeliveryOrder, DeliveryOrderStatus, StoreBranch } from "@/types/domain";

const TRACK_STAGES: Array<{
  key: DeliveryOrderStatus;
  label: string;
}> = [
  { key: "placed", label: "Order Confirmed" },
  { key: "packing", label: "Store Processing & Packing" },
  { key: "assigned", label: "Delivery Partner Assigned" },
  { key: "out_for_delivery", label: "Out for Delivery (Live GPS)" },
  { key: "delivered", label: "Delivery Complete" },
];

function getStageIndex(status: DeliveryOrderStatus): number {
  if (status === "placed" || status === "confirmed") return 0;
  if (status === "packing" || status === "ready_for_pickup") return 1;
  if (status === "assigned" || status === "picked_up") return 2;
  if (status === "out_for_delivery") return 3;
  if (status === "delivered") return 4;
  return 0;
}

interface LiveOrderTrackerCardProps {
  order: DeliveryOrder;
  store?: StoreBranch;
}

export function LiveOrderTrackerCard({ order, store }: LiveOrderTrackerCardProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const layerGroupRef = useRef<LType.LayerGroup | null>(null);

  const [etaMinutes, setEtaMinutes] = useState<number | null>(null);
  const [distanceKm, setDistanceKm] = useState<string | null>(null);

  const storeLat = store?.latitude ?? 12.9784;
  const storeLon = store?.longitude ?? 77.6408;
  const dropLat = order.customerLocation?.latitude ?? 12.9712;
  const dropLon = order.customerLocation?.longitude ?? 77.6485;
  const riderLat = order.liveLocation?.latitude ?? storeLat;
  const riderLon = order.liveLocation?.longitude ?? storeLon;

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (!mapContainerRef.current) return;
      const L = (await import("leaflet")).default;
      if (cancelled || !mapContainerRef.current) return;

      if (!mapRef.current) {
        const map = L.map(mapContainerRef.current, {
          center: [dropLat, dropLon],
          zoom: 14,
          zoomControl: true,
        });
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
          maxZoom: 19,
        }).addTo(map);
        mapRef.current = map;
        layerGroupRef.current = L.layerGroup().addTo(map);
      }

      const map = mapRef.current;
      const group = layerGroupRef.current!;
      group.clearLayers();

      // Store pin
      const storeIcon = L.divIcon({
        className: "pt-store-pin",
        html: `<div style="padding:3px 7px;border-radius:8px;background:#202820;color:#fff;font-size:10px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;">Pavan Store</div>`,
        iconSize: [74, 22],
        iconAnchor: [37, 11],
      });
      L.marker([storeLat, storeLon], { icon: storeIcon })
        .addTo(group)
        .bindPopup(store?.name || "Pavan Traders Store");

      // Customer dropoff pin
      const homeIcon = L.divIcon({
        className: "pt-home-pin",
        html: `<div style="padding:3px 8px;border-radius:9999px;background:#168447;color:#fff;font-size:10px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;">Dropoff</div>`,
        iconSize: [58, 22],
        iconAnchor: [29, 11],
      });
      L.marker([dropLat, dropLon], { icon: homeIcon })
        .addTo(group)
        .bindPopup(order.deliveryAddress);

      // Rider live pin
      if (order.deliveryPersonName && order.status !== "delivered") {
        const riderIcon = L.divIcon({
          className: "pt-rider-pin",
          html: `<div style="padding:4px 8px;border-radius:9999px;background:#F59E0B;color:#202820;font-size:10px;font-weight:800;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.28);white-space:nowrap;">Rider Live</div>`,
          iconSize: [76, 24],
          iconAnchor: [38, 12],
        });
        L.marker([riderLat, riderLon], { icon: riderIcon })
          .addTo(group)
          .bindPopup(`${order.deliveryPersonName} (Live)`);
      }

      try {
        const res = await fetch(
          `/api/location/route?fromLat=${riderLat}&fromLon=${riderLon}&toLat=${dropLat}&toLon=${dropLon}`
        );
        if (!cancelled && res.ok) {
          const data = await res.json();
          const coords: [number, number][] = data.coordinates ?? [
            [riderLat, riderLon],
            [dropLat, dropLon],
          ];
          setEtaMinutes(Math.max(1, Math.round((data.durationSeconds || 300) / 60)));
          setDistanceKm(((data.distanceMeters || 800) / 1000).toFixed(1));

          L.polyline(coords, {
            color: "#168447",
            weight: 4,
            opacity: 0.9,
            dashArray: "8 6",
          }).addTo(group);

          const bounds = L.latLngBounds([
            [storeLat, storeLon],
            [riderLat, riderLon],
            [dropLat, dropLon],
            ...coords,
          ]);
          map.fitBounds(bounds, { padding: [36, 36] });
        }
      } catch {
        const bounds = L.latLngBounds([
          [storeLat, storeLon],
          [riderLat, riderLon],
          [dropLat, dropLon],
        ]);
        map.fitBounds(bounds, { padding: [36, 36] });
      }

      setTimeout(() => map.invalidateSize(), 150);
    };

    init();

    let ro: ResizeObserver | null = null;
    if (mapContainerRef.current && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        mapRef.current?.invalidateSize();
      });
      ro.observe(mapContainerRef.current);
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [
    storeLat,
    storeLon,
    dropLat,
    dropLon,
    riderLat,
    riderLon,
    order.deliveryAddress,
    order.deliveryPersonName,
    order.status,
    store?.name,
  ]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  const currentStage = getStageIndex(order.status);

  return (
    <div className="kp-motion-card overflow-hidden rounded-[12px] border border-[#168447]/20 bg-white">
      {/* Solid #168447 Header (Zero gradients) */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#168447] px-4 py-3 text-white">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-white/15">
            <Truck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-semibold text-white/85">
              {order.status === "delivered"
                ? "Delivered Successfully"
                : order.status === "cancelled"
                ? "Order Cancelled"
                : order.arrivalNotifiedAt
                ? "Delivery Partner Arrived"
                : "Live Delivery Tracking"}
            </div>
            <div className="text-sm font-bold">
              {order.status === "delivered"
                ? "Delivered to your doorstep"
                : order.arrivalNotifiedAt
                ? "Please meet your delivery partner at the address"
                : etaMinutes
                ? `Arriving in ~${etaMinutes} mins (${distanceKm} km away)`
                : "Preparing your groceries"}
            </div>
          </div>
        </div>

        {order.paymentMethod === "prepaid_online" &&
          order.status !== "delivered" &&
          order.status !== "cancelled" && (
          <div className="flex items-center gap-1.5 rounded-[10px] bg-[#F59E0B] px-3 py-1.5 text-xs font-bold text-[#202820]">
            <KeyRound className="h-3.5 w-3.5" />
            <span>Delivery OTP:</span>
            <span className="font-mono text-sm">{order.deliveryOtp}</span>
          </div>
        )}
      </div>

      {!!order.pickupProofCount && (
        <div className="border-b border-emerald-100 bg-emerald-50/70 px-4 py-3">
          <div className="text-xs font-bold text-emerald-900">
            Your order has been packed and picked up
          </div>
          <p className="mt-1 text-[11px] text-emerald-800/75">
            Pickup photos shared by your delivery partner
          </p>
          <div className="mt-2 flex gap-2 overflow-x-auto">
            {Array.from(
              { length: Math.min(order.pickupProofCount, 3) },
              (_, index) => (
                <img
                  key={`${order.id}-customer-proof-${index}`}
                  src={`/api/delivery/proofs?orderId=${encodeURIComponent(
                    order.id
                  )}&index=${index}`}
                  alt={`Pickup photo ${index + 1} for order ${order.orderNumber}`}
                  className="h-16 w-16 shrink-0 rounded-lg border border-emerald-200 bg-white object-cover"
                />
              )
            )}
          </div>
        </div>
      )}

      {order.arrivalNotifiedAt && (
        <div
          role="status"
          className="flex items-start gap-2 border-b border-emerald-100 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Your delivery partner has arrived. Please meet them to receive your order.
            <span className="mt-1 block text-[10px] text-emerald-800/70">
              Notified {new Date(order.arrivalNotifiedAt).toLocaleTimeString("en-IN")}
            </span>
          </span>
        </div>
      )}

      {/* Map + Stepper */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className="relative z-0 h-64 overflow-hidden bg-[#F4F7F4] lg:col-span-7 lg:h-72">
          <div ref={mapContainerRef} className="h-full w-full" />
          {order.liveLocation && (
            <div className="pointer-events-none absolute top-2 left-2 z-10 flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-[#168447] shadow-xs">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[#168447]" />
              Live GPS · {new Date(order.liveLocation.updatedAt).toLocaleTimeString("en-IN")}
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between space-y-4 p-4 lg:col-span-5">
          <div>
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#202820]/60">
              Order Status Timeline
            </div>
            <div className="space-y-2">
              {TRACK_STAGES.map((st, idx) => {
                const done = idx <= currentStage;
                const active = idx === currentStage && order.status !== "delivered";
                return (
                  <div key={st.key} className="flex items-center gap-2.5 text-xs">
                    <div
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                        done
                          ? "bg-[#168447] text-white"
                          : "border border-slate-300 bg-white text-slate-400"
                      }`}
                    >
                      {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
                    </div>
                    <span
                      className={
                        active
                          ? "font-bold text-[#168447]"
                          : done
                          ? "font-semibold text-[#202820]"
                          : "text-slate-400"
                      }
                    >
                      {st.label}
                    </span>
                    {active && (
                      <span className="rounded-full bg-[#F59E0B]/20 px-2 py-0.5 text-[10px] font-bold text-[#202820]">
                        Active
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
            {order.deliveryPersonName ? (
              <div className="flex items-center justify-between rounded-[10px] bg-[#F4F7F4] p-2.5">
                <div>
                  <div className="font-bold text-[#202820]">
                    {order.deliveryPersonName}
                  </div>
                  <div className="text-[11px] text-[#202820]/70">
                    Delivery Partner
                    {order.vehicleNumber ? ` · ${order.vehicleNumber}` : ""}
                  </div>
                </div>
                {order.deliveryPersonPhone && (
                  <a
                    href={`tel:${order.deliveryPersonPhone}`}
                    className="inline-flex items-center gap-1 rounded-[10px] bg-[#168447] px-2.5 py-1.5 text-[11px] font-semibold text-white"
                  >
                    <Phone className="h-3 w-3" /> Call
                  </a>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-[10px] bg-[#F4F7F4] p-2.5 text-[#202820]/75">
                <Clock className="h-4 w-4 text-[#F59E0B]" />
                <span>Assigning nearest Pavan Traders rider…</span>
              </div>
            )}

            <div className="flex items-start gap-1.5 text-[11px] text-[#202820]/75">
              <Store className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#168447]" />
              <span>From: {store?.name || "Pavan Traders"}</span>
            </div>
            <div className="flex items-start gap-1.5 text-[11px] text-[#202820]/75">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#168447]" />
              <span>
                To: {order.deliveryAddress}
                {order.deliveryZipcode ? ` · ${order.deliveryZipcode}` : ""}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
