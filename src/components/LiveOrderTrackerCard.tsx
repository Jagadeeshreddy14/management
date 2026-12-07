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
import { loadGoogleMapsLibraries } from "@/lib/google-maps-loader";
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
  const mapRef = useRef<google.maps.Map | null>(null);
  const markersRef = useRef<google.maps.Marker[]>([]);
  const routeLineRef = useRef<google.maps.Polyline | null>(null);
  const googleMapsApiKey =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ?? "";

  const [etaMinutes, setEtaMinutes] = useState<number | null>(null);
  const [distanceKm, setDistanceKm] = useState<string | null>(null);
  const [shouldLoadMap, setShouldLoadMap] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState("");
  const [routeWarning, setRouteWarning] = useState("");
  const hasMap = order.status !== "delivered" && order.status !== "cancelled";

  const storeLat = store?.latitude ?? 12.9784;
  const storeLon = store?.longitude ?? 77.6408;
  const dropLat = order.customerLocation?.latitude ?? 12.9712;
  const dropLon = order.customerLocation?.longitude ?? 77.6485;
  const riderLat = order.liveLocation?.latitude ?? storeLat;
  const riderLon = order.liveLocation?.longitude ?? storeLon;

  useEffect(() => {
    if (!hasMap) {
      setShouldLoadMap(false);
      setMapReady(false);
      if (mapRef.current) {
        google.maps.event.clearInstanceListeners(mapRef.current);
        mapRef.current = null;
      }
      markersRef.current.forEach((marker) => marker.setMap(null));
      markersRef.current = [];
      routeLineRef.current?.setMap(null);
      routeLineRef.current = null;
      return;
    }

    const container = mapContainerRef.current;
    if (!container) return;
    if (typeof IntersectionObserver === "undefined") {
      setShouldLoadMap(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setShouldLoadMap(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [hasMap]);

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (!hasMap || !shouldLoadMap || !mapContainerRef.current) return;
      if (!googleMapsApiKey) {
        setMapError(
          "Google Maps is not configured. Add NEXT_PUBLIC_GOOGLE_MAPS_API_KEY to the deployment and rebuild."
        );
        return;
      }

      setMapReady(false);
      setMapError("");
      setRouteWarning("");
      try {
        const { Map, Marker, Polyline } = await loadGoogleMapsLibraries(
          googleMapsApiKey
        );
        if (cancelled || !mapContainerRef.current) return;

        const map =
          mapRef.current ??
          new Map(mapContainerRef.current, {
            center: { lat: dropLat, lng: dropLon },
            zoom: 14,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
          });
        mapRef.current = map;
        markersRef.current.forEach((marker) => marker.setMap(null));
        markersRef.current = [];
        routeLineRef.current?.setMap(null);
        routeLineRef.current = null;

        const storeMarker = new Marker({
          map,
          position: { lat: storeLat, lng: storeLon },
          title: store?.name || "Store",
          label: { text: "Store", color: "#202820", fontWeight: "700" },
        });
        const dropMarker = new Marker({
          map,
          position: { lat: dropLat, lng: dropLon },
          title: "Delivery address",
          label: { text: "Home", color: "#168447", fontWeight: "700" },
        });
        markersRef.current.push(storeMarker, dropMarker);

        if (order.deliveryPersonName) {
          markersRef.current.push(
            new Marker({
              map,
              position: { lat: riderLat, lng: riderLon },
              title: "Delivery partner (Live)",
              label: { text: "🏍️", fontSize: "20px" },
            })
          );
        }

        const directCoordinates: [number, number][] = [
          [riderLat, riderLon],
          [dropLat, dropLon],
        ];
        routeLineRef.current = new Polyline({
          map,
          path: directCoordinates.map(([lat, lng]) => ({ lat, lng })),
          strokeColor: "#168447",
          strokeOpacity: 0.9,
          strokeWeight: 4,
        });
        const bounds = new google.maps.LatLngBounds();
        bounds.extend({ lat: storeLat, lng: storeLon });
        bounds.extend({ lat: riderLat, lng: riderLon });
        bounds.extend({ lat: dropLat, lng: dropLon });
        map.fitBounds(bounds, 36);
        setMapReady(true);

        try {
          const response = await fetch(
            `/api/location/route?fromLat=${riderLat}&fromLon=${riderLon}&toLat=${dropLat}&toLon=${dropLon}`
          );
          if (cancelled) return;
          if (response.ok) {
            const data = await response.json();
            const hasRoadRoute =
              Array.isArray(data.coordinates) &&
              data.coordinates.length > 1;
            if (Number.isFinite(data.durationSeconds)) {
              setEtaMinutes(Math.max(1, Math.round(data.durationSeconds / 60)));
            }
            if (Number.isFinite(data.distanceMeters)) {
              setDistanceKm((data.distanceMeters / 1000).toFixed(1));
            }
            if (hasRoadRoute) {
              routeLineRef.current?.setMap(null);
              routeLineRef.current = new Polyline({
                map,
                path: data.coordinates.map(([lat, lng]: [number, number]) => ({
                  lat,
                  lng,
                })),
                strokeColor: "#168447",
                strokeOpacity: 0.9,
                strokeWeight: 4,
              });
              data.coordinates.forEach(([lat, lng]: [number, number]) =>
                bounds.extend({ lat, lng })
              );
              map.fitBounds(bounds, 36);
            } else {
              setRouteWarning("Road directions are unavailable; showing a direct route.");
            }
          } else {
            setRouteWarning("Road directions are unavailable; showing a direct route.");
          }
        } catch {
          if (!cancelled) {
            setRouteWarning("Road directions are unavailable; showing a direct route.");
          }
        }

        if (cancelled) return;
      } catch (error) {
        if (cancelled) return;
        console.error("Failed to load the live delivery map", error);
        setMapError(
          "Google Maps could not load. Check the API key, billing, Maps JavaScript API, and allowed website referrers."
        );
      }
    };

    void init();

    let ro: ResizeObserver | null = null;
    if (mapContainerRef.current && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        const map = mapRef.current;
        if (map) {
          google.maps.event.trigger(map, "resize");
          map.setCenter({ lat: dropLat, lng: dropLon });
        }
      });
      ro.observe(mapContainerRef.current);
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [
    hasMap,
    shouldLoadMap,
    googleMapsApiKey,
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
      if (mapRef.current) google.maps.event.clearInstanceListeners(mapRef.current);
      markersRef.current.forEach((marker) => marker.setMap(null));
      routeLineRef.current?.setMap(null);
      mapRef.current = null;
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
        {hasMap && (
          <div className="relative z-0 h-64 overflow-hidden bg-[#F4F7F4] lg:col-span-7 lg:h-72">
            <div ref={mapContainerRef} className="h-full w-full" />
            {!shouldLoadMap && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-slate-500">
                Google Maps loads when you view this order
              </div>
            )}
            {shouldLoadMap && !mapReady && !mapError && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#F4F7F4]/80 text-xs font-medium text-slate-500">
                Loading Google Maps…
              </div>
            )}
            {mapError && (
              <div
                role="alert"
                className="absolute inset-x-3 bottom-3 rounded-lg bg-white/95 px-3 py-2 text-[11px] font-medium text-rose-700 shadow"
              >
                {mapError}
              </div>
            )}
            {mapReady && routeWarning && (
              <div className="absolute right-2 bottom-2 rounded-lg bg-white/90 px-2.5 py-1.5 text-[10px] font-medium text-slate-600 shadow">
                {routeWarning}
              </div>
            )}
            {order.liveLocation && (
              <div className="pointer-events-none absolute top-2 left-2 z-10 flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-[#168447] shadow-xs">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#168447]" />
                Live GPS · {new Date(order.liveLocation.updatedAt).toLocaleTimeString("en-IN")}
              </div>
            )}
          </div>
        )}

        <div className={`flex flex-col justify-between space-y-4 p-4 ${hasMap ? "lg:col-span-5" : "lg:col-span-12"}`}>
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
                <div className="flex items-center gap-2">
                  <span role="img" aria-label="Delivery rider" className="text-xl">
                    🏍️
                  </span>
                  <div>
                  <div className="font-bold text-[#202820]">
                    Delivery Partner
                  </div>
                  <div className="text-[11px] text-[#202820]/70">
                    {order.vehicleNumber ? ` · ${order.vehicleNumber}` : ""}
                  </div>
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
                <span>Assigning a delivery partner…</span>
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
