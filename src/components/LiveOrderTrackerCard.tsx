"use client";

import { useEffect, useRef, useState } from "react";
import {
  Phone,
  CheckCircle2,
  KeyRound,
  ChevronDown,
  ChevronUp,
  Map as MapIcon,
  Bike,
  CircleCheck,
} from "lucide-react";
import { loadGoogleMapsLibraries } from "@/lib/google-maps-loader";
import type { DeliveryOrder, LiveGpsLocation, StoreBranch } from "@/types/domain";

const TRACK_STAGES = [
  { label: "Placed", statuses: ["placed", "confirmed"] },
  { label: "Packing", statuses: ["packing", "ready_for_pickup"] },
  {
    label: "On the way",
    statuses: ["assigned", "picked_up", "out_for_delivery"],
  },
  { label: "Delivered", statuses: ["delivered"] },
] as const;

function getStageIndex(status: DeliveryOrder["status"]): number {
  const index = TRACK_STAGES.findIndex((stage) =>
    (stage.statuses as readonly string[]).includes(status)
  );
  return Math.max(0, index);
}

function getStageTimestamp(
  order: DeliveryOrder,
  statuses: readonly string[]
): string | undefined {
  return order.statusHistory.find((entry) =>
    statuses.includes(entry.status)
  )?.timestamp;
}

function formatTimelineTime(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isValidCoordinates(
  location?: { latitude?: number; longitude?: number } | null
): location is { latitude: number; longitude: number } {
  const { latitude, longitude } = location ?? {};
  return (
    typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === "number" &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function isValidRouteCoordinates(value: unknown): value is [number, number][] {
  return (
    Array.isArray(value) &&
    value.length > 1 &&
    value.every(
      (point) =>
        Array.isArray(point) &&
        point.length === 2 &&
        typeof point[0] === "number" &&
        Number.isFinite(point[0]) &&
        point[0] >= -90 &&
        point[0] <= 90 &&
        typeof point[1] === "number" &&
        Number.isFinite(point[1]) &&
        point[1] >= -180 &&
        point[1] <= 180
    )
  );
}

interface LiveOrderTrackerCardProps {
  order: DeliveryOrder;
  store?: StoreBranch;
  onArrivalNotified?: () => void;
}

export function LiveOrderTrackerCard({
  order,
  store,
  onArrivalNotified,
}: LiveOrderTrackerCardProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markersRef = useRef<google.maps.Marker[]>([]);
  const riderMarkerRef = useRef<google.maps.Marker | null>(null);
  const shopMarkerRef = useRef<google.maps.Marker | null>(null);
  const routeLineRef = useRef<google.maps.Polyline | null>(null);
  const arrivalRadiusRef = useRef<google.maps.Circle | null>(null);
  const lastFocusedRiderPositionRef = useRef<{ lat: number; lng: number } | null>(
    null
  );
  const arrivalNotifiedAtRef = useRef<string | null>(
    order.arrivalNotifiedAt ?? null
  );
  const onArrivalNotifiedRef = useRef(onArrivalNotified);
  const googleMapsApiKey =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ?? "";

  const [liveLocation, setLiveLocation] = useState<LiveGpsLocation | null>(
    order.liveLocation ?? null
  );
  const [arrivalNotifiedAt, setArrivalNotifiedAt] = useState<string | null>(
    order.arrivalNotifiedAt ?? null
  );
  const [etaMinutes, setEtaMinutes] = useState<number | null>(null);
  const [distanceKm, setDistanceKm] = useState<string | null>(null);
  const [shouldLoadMap, setShouldLoadMap] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [showMap, setShowMap] = useState(true);
  const [etaLoading, setEtaLoading] = useState(false);
  const [mapError, setMapError] = useState("");
  const [routeWarning, setRouteWarning] = useState("");
  const hasMap = !["delivered", "cancelled", "rejected", "failed"].includes(
    order.status
  );
  const storePosition = isValidCoordinates(store)
    ? { lat: store.latitude, lng: store.longitude }
    : null;
  const initialRiderPosition = isValidCoordinates(order.liveLocation)
    ? {
        lat: order.liveLocation.latitude,
        lng: order.liveLocation.longitude,
      }
    : null;
  const riderPosition = isValidCoordinates(liveLocation)
    ? { lat: liveLocation.latitude, lng: liveLocation.longitude }
    : null;
  const dropPosition = isValidCoordinates(order.customerLocation)
    ? {
        lat: order.customerLocation.latitude,
        lng: order.customerLocation.longitude,
      }
    : null;
  const routeStart = initialRiderPosition ?? storePosition;
  const hasRouteCoordinates = Boolean(routeStart && dropPosition);
  const currentStage = getStageIndex(order.status);

  useEffect(() => {
    onArrivalNotifiedRef.current = onArrivalNotified;
  }, [onArrivalNotified]);

  useEffect(() => {
    if (!order.liveLocation) return;
    setLiveLocation((current) => {
      if (
        !current ||
        Date.parse(order.liveLocation!.updatedAt) >= Date.parse(current.updatedAt)
      ) {
        return order.liveLocation ?? null;
      }
      return current;
    });
  }, [order.id, order.liveLocation?.updatedAt]);

  useEffect(() => {
    if (!order.arrivalNotifiedAt || arrivalNotifiedAtRef.current) return;
    arrivalNotifiedAtRef.current = order.arrivalNotifiedAt;
    setArrivalNotifiedAt(order.arrivalNotifiedAt);
    onArrivalNotifiedRef.current?.();
  }, [order.arrivalNotifiedAt]);

  useEffect(() => {
    if (
      !hasMap ||
      !order.deliveryPersonId ||
      !["assigned", "picked_up", "out_for_delivery"].includes(order.status)
    ) {
      return;
    }

    let cancelled = false;
    let timeoutId: number | null = null;
    let activeController: AbortController | null = null;
    let hasLoggedError = false;

    const refreshTracking = async () => {
      const controller = new AbortController();
      activeController = controller;

      try {
        const response = await fetch(
          `/api/delivery/tracking?orderId=${encodeURIComponent(order.id)}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (!response.ok) {
          if (!hasLoggedError) {
            console.warn(
              "Could not refresh delivery tracking",
              response.status
            );
            hasLoggedError = true;
          }
          return;
        }

        hasLoggedError = false;
        const data = (await response.json()) as {
          liveLocation?: LiveGpsLocation | null;
          arrivalNotifiedAt?: string | null;
        };
        if (cancelled) return;

        if (
          isValidCoordinates(data.liveLocation) &&
          typeof data.liveLocation.updatedAt === "string"
        ) {
          setLiveLocation((current) => {
            if (
              !current ||
              Date.parse(data.liveLocation!.updatedAt) >=
                Date.parse(current.updatedAt)
            ) {
              return data.liveLocation ?? null;
            }
            return current;
          });
        }

        if (data.arrivalNotifiedAt && !arrivalNotifiedAtRef.current) {
          arrivalNotifiedAtRef.current = data.arrivalNotifiedAt;
          setArrivalNotifiedAt(data.arrivalNotifiedAt);
          onArrivalNotifiedRef.current?.();
        }
      } catch (error) {
        if (
          !cancelled &&
          !(error instanceof Error && error.name === "AbortError") &&
          !hasLoggedError
        ) {
          console.warn("Could not refresh delivery tracking", error);
          hasLoggedError = true;
        }
      } finally {
        if (!cancelled) {
          timeoutId = window.setTimeout(refreshTracking, 2000);
        }
      }
    };

    void refreshTracking();
    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      activeController?.abort();
    };
  }, [hasMap, order.deliveryPersonId, order.id, order.status]);

  useEffect(() => {
    if (!hasMap || !routeStart || !dropPosition) {
      setEtaMinutes(null);
      setDistanceKm(null);
      setEtaLoading(false);
      return;
    }

    const controller = new AbortController();
    setEtaLoading(true);
    void fetch(
      `/api/location/route?fromLat=${routeStart.lat}&fromLon=${routeStart.lng}&toLat=${dropPosition.lat}&toLon=${dropPosition.lng}&estimateOnly=1`,
      { signal: controller.signal, cache: "no-store" }
    )
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json();
        if (Number.isFinite(data.durationSeconds)) {
          setEtaMinutes(Math.max(1, Math.round(data.durationSeconds / 60)));
        }
        if (Number.isFinite(data.distanceMeters)) {
          setDistanceKm((data.distanceMeters / 1000).toFixed(1));
        }
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name !== "AbortError") {
          console.warn("Could not estimate delivery arrival time", error);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setEtaLoading(false);
      });

    return () => controller.abort();
  }, [
    hasMap,
    routeStart?.lat,
    routeStart?.lng,
    dropPosition?.lat,
    dropPosition?.lng,
  ]);

  useEffect(() => {
    if (!hasMap || !hasRouteCoordinates || !showMap) return;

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
  }, [hasMap, hasRouteCoordinates, showMap]);

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (
        !hasMap ||
        !hasRouteCoordinates ||
        !routeStart ||
        !dropPosition ||
        !shouldLoadMap ||
        !mapContainerRef.current
      ) {
        return;
      }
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
            center: dropPosition,
            zoom: 14,
            maxZoom: arrivalNotifiedAt ? 19 : 18,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
          });
        mapRef.current = map;
        map.setOptions({ maxZoom: arrivalNotifiedAt ? 19 : 18 });
        markersRef.current.forEach((marker) => marker.setMap(null));
        markersRef.current = [];
        riderMarkerRef.current = null;
        shopMarkerRef.current = null;
        routeLineRef.current?.setMap(null);
        routeLineRef.current = null;
        arrivalRadiusRef.current?.setMap(null);
        arrivalRadiusRef.current = null;

        if (storePosition) {
          shopMarkerRef.current = new Marker({
            map: initialRiderPosition ? null : map,
            position: storePosition,
            title: store?.name || "Store",
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              fillColor: "#168447",
              fillOpacity: 1,
              scale: 8,
              strokeColor: "#ffffff",
              strokeWeight: 3,
            },
            label: { text: "Shop", color: "#173b2b", fontWeight: "700" },
          });
          markersRef.current.push(shopMarkerRef.current);
        }
        const dropMarker = new Marker({
          map,
          position: dropPosition,
          title: "Delivery address",
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            fillColor: "#168447",
            fillOpacity: 1,
            scale: 9,
            strokeColor: "#ffffff",
            strokeWeight: 3,
          },
          label: { text: "You", color: "#173b2b", fontWeight: "700" },
        });
        markersRef.current.push(dropMarker);
        arrivalRadiusRef.current = new google.maps.Circle({
          map,
          center: dropPosition,
          radius: 10,
          fillColor: "#168447",
          fillOpacity: 0.18,
          strokeColor: "#168447",
          strokeOpacity: 0.9,
          strokeWeight: 2,
          clickable: false,
        });

        riderMarkerRef.current = new Marker({
          map: initialRiderPosition ? map : null,
          position: initialRiderPosition ?? routeStart,
          title: order.deliveryPersonName
            ? `${order.deliveryPersonName} (Live)`
            : "Delivery partner (Live)",
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            fillColor: "#168447",
            fillOpacity: 1,
            scale: 8,
            strokeColor: "#ffffff",
            strokeWeight: 3,
          },
          label: { text: "🏍️", fontSize: "20px" },
        });
        markersRef.current.push(riderMarkerRef.current);
        lastFocusedRiderPositionRef.current = initialRiderPosition;

        const routeStyle: google.maps.PolylineOptions = {
          strokeColor: "#168447",
          strokeOpacity: 0.9,
          strokeWeight: 4,
          icons: [
            {
              icon: {
                path: google.maps.SymbolPath.CIRCLE,
                fillColor: "#168447",
                fillOpacity: 1,
                scale: 3,
                strokeColor: "#ffffff",
                strokeWeight: 1,
              },
              offset: "0",
              repeat: "14px",
            },
          ],
        };
        const bounds = new google.maps.LatLngBounds();
        bounds.extend(routeStart);
        bounds.extend(dropPosition);
        const fitRouteBounds = (minimumZoom?: number) => {
          map.fitBounds(bounds, 36);
          if (minimumZoom === undefined) return;
          google.maps.event.addListenerOnce(map, "idle", () => {
            const currentZoom = map.getZoom();
            if (currentZoom !== undefined && currentZoom < minimumZoom) {
              map.setZoom(minimumZoom);
            }
          });
        };
        fitRouteBounds(arrivalNotifiedAt ? 19 : undefined);
        setMapReady(true);

        try {
          const response = await fetch(
            `/api/location/route?fromLat=${routeStart.lat}&fromLon=${routeStart.lng}&toLat=${dropPosition.lat}&toLon=${dropPosition.lng}`
          );
          if (cancelled) return;
          if (response.ok) {
            const data = await response.json();
            const routeCoordinates: [number, number][] | null =
              isValidRouteCoordinates(data.coordinates)
                ? data.coordinates
                : null;
            if (Number.isFinite(data.durationSeconds)) {
              setEtaMinutes(Math.max(1, Math.round(data.durationSeconds / 60)));
            }
            if (Number.isFinite(data.distanceMeters)) {
              setDistanceKm((data.distanceMeters / 1000).toFixed(1));
            }
            if (
              data.source === "osrm" &&
              routeCoordinates &&
              !arrivalNotifiedAt
            ) {
              routeLineRef.current = new Polyline({
                map,
                path: routeCoordinates.map(([lat, lng]) => ({
                  lat,
                  lng,
                })),
                ...routeStyle,
              });
              routeCoordinates.forEach(([lat, lng]) =>
                bounds.extend({ lat, lng })
              );
              fitRouteBounds(
                Number.isFinite(data.distanceMeters) &&
                  data.distanceMeters <= 250
                  ? 18
                  : undefined
              );
            } else if (!arrivalNotifiedAt) {
              setRouteWarning(
                "Road route unavailable. Showing verified locations only."
              );
            }
          } else {
            setRouteWarning(
              "Road route unavailable. Showing verified locations only."
            );
          }
        } catch {
          if (!cancelled) {
            setRouteWarning(
              "Road route unavailable. Showing verified locations only."
            );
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
        if (map && dropPosition) {
          google.maps.event.trigger(map, "resize");
          map.panTo(lastFocusedRiderPositionRef.current ?? dropPosition);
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
    hasRouteCoordinates,
    shouldLoadMap,
    googleMapsApiKey,
    order.id,
    routeStart?.lat,
    routeStart?.lng,
    dropPosition?.lat,
    dropPosition?.lng,
    order.deliveryAddress,
    order.deliveryPersonName,
    arrivalNotifiedAt,
    order.status,
    store?.name,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    const riderMarker = riderMarkerRef.current;
    if (!mapReady || !map || !riderMarker) return;

    if (!riderPosition) {
      riderMarker.setMap(null);
      shopMarkerRef.current?.setMap(map);
      lastFocusedRiderPositionRef.current = null;
      return;
    }

    riderMarker.setPosition(riderPosition);
    riderMarker.setMap(map);
    shopMarkerRef.current?.setMap(null);

    const previousPosition = lastFocusedRiderPositionRef.current;
    if (
      !previousPosition ||
      Math.abs(previousPosition.lat - riderPosition.lat) > 0.00005 ||
      Math.abs(previousPosition.lng - riderPosition.lng) > 0.00005
    ) {
      map.panTo(riderPosition);
      lastFocusedRiderPositionRef.current = riderPosition;
    }
  }, [mapReady, riderPosition?.lat, riderPosition?.lng]);

  useEffect(() => {
    return () => {
      if (mapRef.current) google.maps.event.clearInstanceListeners(mapRef.current);
      markersRef.current.forEach((marker) => marker.setMap(null));
      routeLineRef.current?.setMap(null);
      arrivalRadiusRef.current?.setMap(null);
      mapRef.current = null;
      riderMarkerRef.current = null;
      shopMarkerRef.current = null;
      arrivalRadiusRef.current = null;
    };
  }, []);

  return (
    <div className="kp-motion-card overflow-hidden rounded-2xl border border-[#dceade] bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#f2f7f3] px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-extrabold tracking-tight text-[#173b2b] sm:text-2xl">
              {arrivalNotifiedAt
                ? "Your delivery partner has arrived"
                : etaMinutes !== null
                  ? `Arriving in ~${etaMinutes} min`
                  : order.status === "out_for_delivery"
                    ? "Your order is on the way"
                    : "Your order is being prepared"}
            </h2>
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-800">
              {order.status === "out_for_delivery" || arrivalNotifiedAt
                ? "On the way"
                : "On time"}
            </span>
          </div>
          <p className="mt-1 text-xs font-medium text-slate-600">
            {etaMinutes !== null
              ? `Estimated delivery in ${etaMinutes} min${distanceKm ? ` · ${distanceKm} km away` : ""}`
              : etaLoading
                ? "Calculating your delivery estimate…"
                : "Delivery estimate will appear when location is available"}
            {liveLocation ? " · Live GPS · 2-sec updates" : ""}
          </p>
        </div>

        {order.paymentMethod === "prepaid_online" &&
          order.status !== "delivered" &&
          order.status !== "cancelled" && (
            <div className="flex items-center gap-1.5 rounded-xl bg-[#eaf5ed] px-3 py-2 text-xs font-bold text-[#173b2b]">
              <KeyRound className="h-3.5 w-3.5" />
              <span>Delivery OTP</span>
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

      {arrivalNotifiedAt && (
        <div
          role="status"
          className="flex items-start gap-2 border-b border-emerald-100 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Your delivery partner has arrived. Please meet them to receive your order.
            <span className="mt-1 block text-[10px] text-emerald-800/70">
              Notified {new Date(arrivalNotifiedAt).toLocaleTimeString("en-IN")}
            </span>
          </span>
        </div>
      )}

      {hasMap && hasRouteCoordinates && (
        <div>
          <button
            type="button"
            aria-expanded={showMap}
            onClick={() => setShowMap((expanded) => !expanded)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-bold text-[#168447] hover:bg-[#f2f7f3]"
          >
            <span className="inline-flex items-center gap-2">
              <MapIcon className="h-4 w-4" />
              {showMap ? "Minimize map" : "View live map"}
              {liveLocation && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] text-emerald-700">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
                  Live
                </span>
              )}
            </span>
            {showMap ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          <div
            className={`relative z-0 h-[220px] w-full overflow-hidden bg-[#f1f4f1] transition-[height] duration-200 sm:h-[280px] lg:h-[340px] ${
              showMap ? "block" : "hidden"
            }`}
            aria-hidden={!showMap}
          >
            <div ref={mapContainerRef} className="h-full w-full" />
            {!shouldLoadMap && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-slate-500">
                Open the map to view your route
              </div>
            )}
            {shouldLoadMap && !mapReady && !mapError && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#f2f7f3]/80 text-xs font-medium text-slate-500">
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
            {liveLocation && (
              <div className="pointer-events-none absolute top-2 left-2 z-10 flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-[#168447] shadow-xs">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#168447]" />
                Live GPS · {new Date(liveLocation.updatedAt).toLocaleTimeString("en-IN")}
              </div>
            )}
            <div className="pointer-events-none absolute bottom-2 left-2 z-10 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1.5 text-[10px] font-bold text-[#173b2b] shadow">
              <span className="h-2 w-2 rounded-full bg-[#168447]/35 ring-1 ring-[#168447]" />
              Arrival zone · 10 m
            </div>
            {etaMinutes !== null && (
              <div className="pointer-events-none absolute top-2 right-2 z-10 rounded-full bg-[#168447] px-3 py-1.5 text-xs font-extrabold text-white shadow">
                {etaMinutes} min
              </div>
            )}
            {arrivalNotifiedAt && (
              <div className="pointer-events-none absolute right-2 bottom-2 z-10 rounded-full bg-[#168447] px-3 py-1.5 text-xs font-extrabold text-white shadow">
                Rider arrived
              </div>
            )}
          </div>
        </div>
      )}
      {hasMap && !hasRouteCoordinates && (
        <div
          role="status"
          className="border-t border-[#dceade] bg-[#f7faf7] px-4 py-3 text-xs font-medium text-slate-600 sm:px-5"
        >
          The map will appear when valid shop and delivery locations are available.
        </div>
      )}

      <div className="px-4 py-4 sm:px-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#202020]">
            Order progress
          </h3>
          <span className="text-[10px] font-semibold text-slate-500">
            Placed {formatTimelineTime(order.createdAt)}
          </span>
        </div>
        <div className="grid grid-cols-4">
          {TRACK_STAGES.map((stage, index) => {
            const complete = index <= currentStage;
            const timestamp =
              getStageTimestamp(order, stage.statuses) ??
              (index === 0 ? order.createdAt : undefined);
            return (
              <div
                key={stage.label}
                className="relative flex min-w-0 flex-col items-center text-center"
              >
                {index > 0 && (
                  <span
                    className={`absolute top-[9px] right-1/2 left-[-50%] h-0.5 ${
                      complete ? "bg-[#168447]" : "bg-slate-200"
                    }`}
                  />
                )}
                <span
                  className={`relative z-10 flex h-5 w-5 items-center justify-center rounded-full ${
                    complete
                      ? "bg-[#168447] text-white"
                      : "border-2 border-slate-200 bg-white text-slate-300"
                  }`}
                >
                  {complete && <CircleCheck className="h-4 w-4" />}
                </span>
                <span
                  className={`mt-2 text-[10px] font-bold leading-tight ${
                    complete ? "text-[#173b2b]" : "text-slate-400"
                  }`}
                >
                  {stage.label}
                </span>
                <span className="mt-0.5 min-h-3 text-[9px] text-slate-400">
                  {formatTimelineTime(timestamp)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {order.deliveryPersonName && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#eaf5ed] text-[#168447]">
              <Bike className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold text-[#202020]">
                {order.deliveryPersonName}
              </div>
              <div className="truncate text-xs text-slate-500">
                Your delivery partner
                {order.vehicleNumber ? ` · ${order.vehicleNumber}` : ""}
              </div>
              {order.deliveryInstructions && (
                <div className="mt-1 truncate text-[11px] font-medium text-[#168447]">
                  Delivery note: {order.deliveryInstructions}
                </div>
              )}
            </div>
          </div>
          {order.deliveryPersonPhone && (
            <a
              href={`tel:${order.deliveryPersonPhone}`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#168447] px-3 py-2 text-xs font-bold text-white hover:bg-[#126e3b]"
            >
              <Phone className="h-3.5 w-3.5" /> Call
            </a>
          )}
        </div>
      )}
    </div>
  );
}
