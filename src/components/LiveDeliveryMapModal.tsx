"use client";

import { useEffect, useRef } from "react";
import { X, Navigation } from "lucide-react";
import type LType from "leaflet";
import type { LiveGpsLocation } from "@/types/domain";

interface LiveDeliveryMapModalProps {
  orderNumber: string;
  customerAddress: string;
  customerLocation?: { latitude: number; longitude: number };
  riderLocation?: LiveGpsLocation;
  riderName?: string;
  onClose: () => void;
}

export function LiveDeliveryMapModal({
  orderNumber,
  customerAddress,
  customerLocation,
  riderLocation,
  riderName,
  onClose,
}: LiveDeliveryMapModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LType.Map | null>(null);

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (!containerRef.current) return;
      const L = (await import("leaflet")).default;
      if (cancelled || !containerRef.current) return;

      const centerLat =
        riderLocation?.latitude ?? customerLocation?.latitude ?? 12.9784;
      const centerLon =
        riderLocation?.longitude ?? customerLocation?.longitude ?? 77.6408;

      const map = L.map(containerRef.current, {
        center: [centerLat, centerLon],
        zoom: 15,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      const points: [number, number][] = [];

      if (customerLocation) {
        const custIcon = L.divIcon({
          className: "kiranapro-cust-pin",
          html: `<div style="padding:4px 8px;border-radius:9999px;background:#0f766e;color:#fff;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.3);white-space:nowrap;">Dropoff</div>`,
          iconSize: [64, 26],
          iconAnchor: [32, 13],
        });
        L.marker([customerLocation.latitude, customerLocation.longitude], {
          icon: custIcon,
        })
          .addTo(map)
          .bindPopup(`Delivery Address: ${customerAddress}`);
        points.push([customerLocation.latitude, customerLocation.longitude]);
      }

      if (riderLocation) {
        const riderIcon = L.divIcon({
          className: "kiranapro-rider-pin",
          html: `<div style="padding:4px 8px;border-radius:9999px;background:#1d4ed8;color:#fff;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.3);white-space:nowrap;">Rider Live</div>`,
          iconSize: [74, 26],
          iconAnchor: [37, 13],
        });
        L.marker([riderLocation.latitude, riderLocation.longitude], {
          icon: riderIcon,
        })
          .addTo(map)
          .bindPopup(
            `${riderName || "Delivery Partner"} (Updated ${new Date(
              riderLocation.updatedAt
            ).toLocaleTimeString("en-IN")})`
          );
        points.push([riderLocation.latitude, riderLocation.longitude]);
      }

      if (points.length >= 2) {
        map.fitBounds(points, { padding: [40, 40] });
      }

      mapRef.current = map;
      setTimeout(() => map.invalidateSize(), 150);
    };

    init();

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [customerAddress, customerLocation, riderLocation, riderName]);

  return (
    <div className="fixed inset-0 z-[1600] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs">
      <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Navigation className="h-4 w-4 text-teal-700" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Live Map Tracking — {orderNumber}
              </h3>
              <p className="text-[11px] text-slate-500">{customerAddress}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div ref={containerRef} className="relative z-0 h-80 w-full overflow-hidden bg-slate-100" />

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2.5 text-xs text-slate-600">
          <span>
            {riderLocation
              ? `Rider GPS updated at ${new Date(
                  riderLocation.updatedAt
                ).toLocaleTimeString("en-IN")}`
              : "Showing customer dropoff pin"}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white"
          >
            Close Map
          </button>
        </div>
      </div>
    </div>
  );
}
