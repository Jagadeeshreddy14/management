"use client";

import { useEffect, useRef } from "react";
import type LType from "leaflet";
import type { StoreBranch } from "@/types/domain";

export function StoresCoverageMap({ stores }: { stores: StoreBranch[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const groupRef = useRef<LType.LayerGroup | null>(null);

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (!containerRef.current) return;
      const L = (await import("leaflet")).default;
      if (cancelled || !containerRef.current) return;

      const first = stores.find((s) => s.latitude && s.longitude);
      const centerLat = first?.latitude ?? 20.5937;
      const centerLon = first?.longitude ?? 78.9629;

      if (!mapRef.current) {
        const map = L.map(containerRef.current, {
          center: [centerLat, centerLon],
          zoom: first ? 11 : 5,
        });
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
          maxZoom: 19,
        }).addTo(map);
        mapRef.current = map;
        groupRef.current = L.layerGroup().addTo(map);
      }

      const map = mapRef.current;
      const group = groupRef.current!;
      group.clearLayers();

      const boundsPoints: [number, number][] = [];

      for (const store of stores) {
        if (store.latitude === undefined || store.longitude === undefined) continue;
        const pos: [number, number] = [store.latitude, store.longitude];
        boundsPoints.push(pos);

        const color = !store.isActive
          ? "#64748b"
          : store.acceptsOrders
          ? "#168447"
          : "#F59E0B";

        const radiusMeters = (store.deliverySettings?.radiusKm ?? 20) * 1000;
        L.circle(pos, {
          radius: radiusMeters,
          color,
          fillColor: color,
          fillOpacity: 0.1,
          weight: 2,
        }).addTo(group);

        const pin = L.divIcon({
          className: "pt-branch-pin",
          html: `<div style="padding:3px 8px;border-radius:8px;background:${color};color:#fff;font-size:10px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;">${store.code} (${store.deliverySettings?.radiusKm ?? 20} km)</div>`,
          iconSize: [96, 24],
          iconAnchor: [48, 12],
        });
        L.marker(pos, { icon: pin })
          .addTo(group)
          .bindPopup(
            `<strong>${store.name}</strong><br/>Radius: ${
              store.deliverySettings?.radiusKm ?? 20
            } km<br/>${store.acceptsOrders ? "Accepting Orders" : "Paused / Closed"}`
          );
      }

      if (boundsPoints.length === 1) {
        map.setView(boundsPoints[0], 11);
      } else if (boundsPoints.length > 1) {
        map.fitBounds(boundsPoints, { padding: [45, 45] });
      }

      setTimeout(() => map.invalidateSize(), 150);
    };

    init();

    let ro: ResizeObserver | null = null;
    if (containerRef.current && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        mapRef.current?.invalidateSize();
      });
      ro.observe(containerRef.current);
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [stores]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  return (
    <div className="relative z-0 overflow-hidden rounded-[12px] border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 text-xs">
        <span className="font-bold text-[#202820]">
          Store Locations &amp; Delivery Radius Coverage
        </span>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1 font-semibold text-[#168447]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#168447]" /> Accepting Orders
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-[#b45309]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" /> Orders Paused
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-slate-500">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Inactive
          </span>
        </div>
      </div>
      <div ref={containerRef} className="relative z-0 h-72 w-full overflow-hidden bg-[#F4F7F4]" />
    </div>
  );
}
