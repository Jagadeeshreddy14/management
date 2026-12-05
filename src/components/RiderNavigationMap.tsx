"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Navigation,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type LType from "leaflet";
import type { DeliveryOrder, StoreBranch } from "@/types/domain";

interface RouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  maneuverType: string;
  modifier: string;
}

interface RiderNavigationMapProps {
  order: DeliveryOrder;
  store?: StoreBranch;
}

function StepIcon({ maneuverType, modifier }: { maneuverType: string; modifier: string }) {
  if (maneuverType === "arrive") return <Flag className="h-5 w-5" />;
  if (modifier.includes("left")) return <CornerUpLeft className="h-5 w-5" />;
  if (modifier.includes("right")) return <CornerUpRight className="h-5 w-5" />;
  return <ArrowUp className="h-5 w-5" />;
}

export function RiderNavigationMap({ order, store }: RiderNavigationMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const layerGroupRef = useRef<LType.LayerGroup | null>(null);

  const [steps, setSteps] = useState<RouteStep[]>([]);
  const [distanceMeters, setDistanceMeters] = useState<number>(0);
  const [durationSeconds, setDurationSeconds] = useState<number>(0);
  const [showAllSteps, setShowAllSteps] = useState(true);

  const startLat = order.liveLocation?.latitude ?? store?.latitude ?? 12.9784;
  const startLon = order.liveLocation?.longitude ?? store?.longitude ?? 77.6408;
  const endLat = order.customerLocation?.latitude ?? 12.9712;
  const endLon = order.customerLocation?.longitude ?? 77.6485;

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (!mapContainerRef.current) return;
      const L = (await import("leaflet")).default;
      if (cancelled || !mapContainerRef.current) return;

      if (!mapRef.current) {
        const map = L.map(mapContainerRef.current, {
          center: [startLat, startLon],
          zoom: 15,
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

      const startIcon = L.divIcon({
        className: "kp-nav-start",
        html: `<div style="width:20px;height:20px;border-radius:9999px;background:#2563eb;border:3px solid #fff;box-shadow:0 2px 8px rgba(37,99,235,0.6);"></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      });
      L.marker([startLat, startLon], { icon: startIcon })
        .addTo(group)
        .bindPopup(order.liveLocation ? "Your Live GPS" : store?.name || "Store Pickup");

      const endIcon = L.divIcon({
        className: "kp-nav-end",
        html: `<div style="padding:3px 8px;border-radius:9999px;background:#dc2626;color:#fff;font-size:10px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.35);white-space:nowrap;">Dropoff</div>`,
        iconSize: [58, 22],
        iconAnchor: [29, 11],
      });
      L.marker([endLat, endLon], { icon: endIcon })
        .addTo(group)
        .bindPopup(order.deliveryAddress);

      try {
        const res = await fetch(
          `/api/location/route?fromLat=${startLat}&fromLon=${startLon}&toLat=${endLat}&toLon=${endLon}`
        );
        if (!cancelled && res.ok) {
          const data = await res.json();
          const coords: [number, number][] = data.coordinates ?? [
            [startLat, startLon],
            [endLat, endLon],
          ];
          setSteps(data.steps ?? []);
          setDistanceMeters(data.distanceMeters ?? 0);
          setDurationSeconds(data.durationSeconds ?? 0);

          // Google-Maps-style route casing + inner vivid blue path
          L.polyline(coords, {
            color: "#1e40af",
            weight: 8,
            opacity: 0.35,
          }).addTo(group);
          L.polyline(coords, {
            color: "#2563eb",
            weight: 5,
            opacity: 0.95,
          }).addTo(group);

          const bounds = L.latLngBounds([[startLat, startLon], [endLat, endLon], ...coords]);
          map.fitBounds(bounds, { padding: [36, 36] });
        }
      } catch {
        const bounds = L.latLngBounds([
          [startLat, startLon],
          [endLat, endLon],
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
  }, [startLat, startLon, endLat, endLon, order.deliveryAddress, order.liveLocation, store?.name]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  const nextStep = steps.find((s) => s.maneuverType !== "arrive") ?? steps[0];
  const etaMins = Math.max(1, Math.round(durationSeconds / 60));
  const distKm = (distanceMeters / 1000).toFixed(1);

  return (
    <div className="overflow-hidden rounded-2xl border border-emerald-700/20 bg-white shadow-sm">
      {/* Google Maps-inspired Top Turn Instruction Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-800 px-4 py-3 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 ring-1 ring-white/20">
            {nextStep ? (
              <StepIcon
                maneuverType={nextStep.maneuverType}
                modifier={nextStep.modifier}
              />
            ) : (
              <Navigation className="h-5 w-5" />
            )}
          </div>
          <div>
            <div className="text-xs font-semibold text-emerald-200">
              {nextStep && nextStep.distanceMeters > 0
                ? `In ${nextStep.distanceMeters} m`
                : "Route Navigation"}
            </div>
            <div className="text-sm font-bold leading-snug">
              {nextStep?.instruction || `Navigate to ${order.deliveryAddress}`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-xl bg-emerald-900/70 px-3 py-1.5 text-right text-xs">
            <div className="font-bold text-emerald-200">{etaMins} min</div>
            <div className="text-[10px] text-emerald-100">{distKm} km</div>
          </div>
          <a
            href={`https://www.google.com/maps/dir/?api=1&origin=${startLat},${startLon}&destination=${endLat},${endLon}&travelmode=driving`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-2 text-xs font-bold text-emerald-900 shadow-xs hover:bg-emerald-50"
          >
            <Navigation className="h-3.5 w-3.5" /> Google Maps
          </a>
        </div>
      </div>

      {/* Map + Turn-by-Turn Steps Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className="relative z-0 h-64 overflow-hidden bg-slate-100 lg:col-span-7 lg:h-72">
          <div ref={mapContainerRef} className="h-full w-full" />
        </div>

        <div className="border-t border-slate-200 bg-slate-50 p-3 lg:col-span-5 lg:border-t-0 lg:border-l">
          <button
            type="button"
            onClick={() => setShowAllSteps((v) => !v)}
            className="mb-2 flex w-full items-center justify-between text-xs font-bold text-slate-800"
          >
            <span>Turn-by-Turn Directions ({steps.length} steps)</span>
            {showAllSteps ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>

          {showAllSteps && (
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {steps.length === 0 ? (
                <p className="text-slate-400">Calculating road route…</p>
              ) : (
                steps.map((st, idx) => (
                  <div
                    key={idx}
                    className={`flex items-start justify-between gap-2 rounded-xl border p-2 ${
                      idx === 0
                        ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                        : "border-slate-200 bg-white text-slate-700"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 text-emerald-700">
                        <StepIcon
                          maneuverType={st.maneuverType}
                          modifier={st.modifier}
                        />
                      </span>
                      <span className="font-medium leading-snug">{st.instruction}</span>
                    </div>
                    {st.distanceMeters > 0 && (
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-500">
                        {st.distanceMeters >= 1000
                          ? `${(st.distanceMeters / 1000).toFixed(1)} km`
                          : `${st.distanceMeters} m`}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
