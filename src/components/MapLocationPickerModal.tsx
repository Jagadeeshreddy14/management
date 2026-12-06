"use client";

import { useEffect, useRef, useState } from "react";
import {
  X,
  LocateFixed,
  Search,
  MapPin,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import type LType from "leaflet";
import type { ServiceableZipcode } from "@/types/domain";
import {
  getDistanceKm,
  isDeliveryLocationServiceable,
} from "@/lib/delivery-coverage";

interface SearchResult {
  displayName: string;
  latitude: number;
  longitude: number;
  zipcode: string;
  areaName: string;
  placeType: string;
}

interface MapLocationPickerModalProps {
  initialLat?: number;
  initialLon?: number;
  initialAddress?: string;
  initialZipcode?: string;
  branchName?: string;
  restrictDeliveryToZipcodes?: boolean;
  serviceableZipcodes?: ServiceableZipcode[];
  storeLatitude?: number;
  storeLongitude?: number;
  deliveryRadiusKm?: number;
  onConfirm: (selection: {
    latitude: number;
    longitude: number;
    address: string;
    zipcode: string;
  }) => void;
  onClose: () => void;
}

export function MapLocationPickerModal({
  initialLat,
  initialLon,
  initialAddress = "",
  initialZipcode = "",
  branchName = "Store",
  restrictDeliveryToZipcodes = true,
  serviceableZipcodes = [],
  storeLatitude,
  storeLongitude,
  deliveryRadiusKm = 20,
  onConfirm,
  onClose,
}: MapLocationPickerModalProps) {
  const hasInitialLocation =
    Number.isFinite(initialLat) && Number.isFinite(initialLon);
  const hasStoreLocation =
    Number.isFinite(storeLatitude) && Number.isFinite(storeLongitude);
  const mapLat = hasInitialLocation
    ? initialLat!
    : hasStoreLocation
      ? storeLatitude!
      : 20.5937;
  const mapLon = hasInitialLocation
    ? initialLon!
    : hasStoreLocation
      ? storeLongitude!
      : 78.9629;
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const markerRef = useRef<LType.Marker | null>(null);
  const reverseLookupRef = useRef(0);
  const gpsWatchRef = useRef<number | null>(null);
  const gpsTimeoutRef = useRef<number | null>(null);
  const bestGpsPositionRef = useRef<GeolocationPosition | null>(null);

  const [lat, setLat] = useState(mapLat);
  const [lon, setLon] = useState(mapLon);
  const [address, setAddress] = useState(initialAddress);
  const [zipcode, setZipcode] = useState(initialZipcode);
  const [resolving, setResolving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [statusNote, setStatusNote] = useState(
    "Click anywhere on the map or drag the pin to set your exact delivery spot."
  );

  const resolveCoords = async (nextLat: number, nextLon: number) => {
    const lookupId = ++reverseLookupRef.current;
    setLat(nextLat);
    setLon(nextLon);
    setGpsAccuracyMeters(null);
    setResolving(true);
    try {
      const res = await fetch(
        `/api/location/reverse?lat=${encodeURIComponent(nextLat)}&lon=${encodeURIComponent(
          nextLon
        )}`
      );
      if (res.ok) {
        const data = await res.json();
        if (lookupId !== reverseLookupRef.current) return;
        if (data.address) setAddress(data.address);
        if (data.zipcode && /^\d{5,6}$/.test(data.zipcode)) {
          setZipcode(data.zipcode);
          setStatusNote(`PIN ${data.zipcode} found for this location. Verify it before confirming.`);
        }
      }
    } catch {
      // Keep manual address/zipcode editable when offline
    } finally {
      if (lookupId === reverseLookupRef.current) setResolving(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const initMap = async () => {
      if (!mapContainerRef.current) return;
      const L = (await import("leaflet")).default;
      if (cancelled || !mapContainerRef.current) return;

      const map = L.map(mapContainerRef.current, {
        center: [mapLat, mapLon],
        zoom: hasInitialLocation || hasStoreLocation ? 15 : 5,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      const pinIcon = L.divIcon({
        className: "kiranapro-map-pin",
        html: `<div style="width:30px;height:30px;border-radius:9999px 9999px 9999px 0;background:#168447;border:3px solid #ffffff;transform:rotate(-45deg);box-shadow:0 4px 10px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;border-radius:9999px;background:#ffffff;transform:rotate(45deg);"></div></div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 30],
      });

      const marker = L.marker([mapLat, mapLon], {
        draggable: true,
        icon: pinIcon,
      }).addTo(map);

      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        resolveCoords(pos.lat, pos.lng);
      });

      map.on("click", (ev: LType.LeafletMouseEvent) => {
        marker.setLatLng(ev.latlng);
        resolveCoords(ev.latlng.lat, ev.latlng.lng);
      });

      mapRef.current = map;
      markerRef.current = marker;

      setTimeout(() => map.invalidateSize(), 150);
    };

    initMap();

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
      if (gpsWatchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
      }
      if (gpsTimeoutRef.current !== null) {
        window.clearTimeout(gpsTimeoutRef.current);
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const movePinTo = (nextLat: number, nextLon: number, skipReverse = false) => {
    if (mapRef.current && markerRef.current) {
      mapRef.current.setView([nextLat, nextLon], 16, { animate: true });
      markerRef.current.setLatLng([nextLat, nextLon]);
    }
    if (!skipReverse) {
      resolveCoords(nextLat, nextLon);
    } else {
      reverseLookupRef.current += 1;
      setResolving(false);
      setGpsAccuracyMeters(null);
      setLat(nextLat);
      setLon(nextLon);
    }
  };

  const handleUseLiveGps = () => {
    if (!navigator.geolocation) {
      setStatusNote("Geolocation is not supported by your browser.");
      return;
    }
    if (!window.isSecureContext) {
      setStatusNote("Precise location requires HTTPS. Open this site over a secure connection.");
      return;
    }

    if (gpsWatchRef.current !== null) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
    }
    if (gpsTimeoutRef.current !== null) {
      window.clearTimeout(gpsTimeoutRef.current);
    }
    bestGpsPositionRef.current = null;
    setLocating(true);
    setGpsAccuracyMeters(null);
    setStatusNote("Locking onto the most accurate GPS position…");

    let finished = false;
    const finishWithPosition = (position: GeolocationPosition) => {
      if (finished) return;
      finished = true;
      if (gpsWatchRef.current !== null) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
        gpsWatchRef.current = null;
      }
      if (gpsTimeoutRef.current !== null) {
        window.clearTimeout(gpsTimeoutRef.current);
        gpsTimeoutRef.current = null;
      }
      const accuracy = Math.max(1, Math.round(position.coords.accuracy));
      setLocating(false);
      setStatusNote(`GPS fix within about ${accuracy} m. Drag the pin to fine-tune the doorstep.`);
      movePinTo(position.coords.latitude, position.coords.longitude);
      setGpsAccuracyMeters(accuracy);
    };

    const finishWithError = (code: number) => {
      if (finished) return;
      finished = true;
      if (gpsWatchRef.current !== null) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
        gpsWatchRef.current = null;
      }
      if (gpsTimeoutRef.current !== null) {
        window.clearTimeout(gpsTimeoutRef.current);
        gpsTimeoutRef.current = null;
      }
      setLocating(false);
      setStatusNote(
        code === 1
          ? "Location permission denied. Allow location access, or pin the spot on the map."
          : code === 2
          ? "GPS signal unavailable. Move outdoors or pin the spot on the map."
          : "Could not get a GPS fix. Try again or pin the spot on the map."
      );
    };

    gpsWatchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (
          !bestGpsPositionRef.current ||
          pos.coords.accuracy < bestGpsPositionRef.current.coords.accuracy
        ) {
          bestGpsPositionRef.current = pos;
        }
        if (pos.coords.accuracy <= 20) finishWithPosition(pos);
      },
      (err) => {
        const bestPosition = bestGpsPositionRef.current;
        if (bestPosition) finishWithPosition(bestPosition);
        else finishWithError(err.code);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
    );
    gpsTimeoutRef.current = window.setTimeout(() => {
      const bestPosition = bestGpsPositionRef.current;
      if (bestPosition) {
        finishWithPosition(bestPosition);
      } else {
        finishWithError(3);
      }
    }, 25000);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    try {
      const res = await fetch(
        `/api/location/search?q=${encodeURIComponent(searchQuery.trim())}&lat=${encodeURIComponent(
          lat
        )}&lon=${encodeURIComponent(lon)}`
      );
      if (res.ok) {
        const data = await res.json();
        const found = data.results ?? [];
        setSearchResults(found);
        if (found.length === 0) {
          setStatusNote("No matching area found — click directly on the map or use Live GPS.");
        }
      }
    } finally {
      setSearching(false);
    }
  };

  const activeZips = serviceableZipcodes.filter((z) => z.isActive);
  const matchedZip = activeZips.find((z) => z.code === zipcode.trim());
  const storeLocation =
    storeLatitude !== undefined && storeLongitude !== undefined
      ? { latitude: storeLatitude, longitude: storeLongitude }
      : undefined;
  const effectiveRadiusKm =
    Number.isFinite(deliveryRadiusKm) && deliveryRadiusKm >= 0
      ? deliveryRadiusKm
      : 20;
  const customerLocation = { latitude: lat, longitude: lon };
  const customerDistanceKm = getDistanceKm(storeLocation, customerLocation);
  const isWithinRadius =
    customerDistanceKm !== null && customerDistanceKm <= effectiveRadiusKm;
  const isZipServiceable = isDeliveryLocationServiceable({
    zipcode,
    restrictDeliveryToZipcodes,
    serviceableZipcodes,
    storeLocation,
    customerLocation,
    radiusKm: effectiveRadiusKm,
  });

  return (
    <div className="fixed inset-0 z-[1600] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs">
      <div className="kp-modal-enter flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-[#168447]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Set Location on Map
              </h3>
              <p className="text-[11px] text-slate-500">{statusNote}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Close map picker"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search & Live GPS Controls */}
        <div className="flex shrink-0 flex-col gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 sm:flex-row">
          <form onSubmit={handleSearch} className="flex flex-1 gap-2">
            <div className="relative flex-1">
              <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search area, street, locality, or PIN code…"
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs outline-none focus:border-[#168447]"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              {searching ? "…" : "Find"}
            </button>
          </form>

          <button
            type="button"
            onClick={handleUseLiveGps}
            disabled={locating}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#168447] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#126b39] disabled:opacity-60"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            {locating ? "Detecting GPS…" : "Use My Live GPS"}
          </button>
        </div>

        {/* Scrollable Map + Footer Body */}
        <div className="flex-1 overflow-y-auto">
          {/* Search Results Dropdown */}
          {searchResults.length > 0 && (
            <div className="max-h-36 divide-y divide-slate-100 overflow-y-auto border-b border-slate-200 bg-white px-4 text-xs">
              {searchResults.map((res, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setAddress(res.displayName);
                    if (res.zipcode) setZipcode(res.zipcode);
                    movePinTo(res.latitude, res.longitude, true);
                    setSearchResults([]);
                  }}
                  className="flex w-full items-center justify-between gap-2 py-2 text-left hover:bg-slate-50"
                >
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block line-clamp-1 text-slate-800">{res.displayName}</span>
                    <span className="block font-mono text-[10px] text-slate-500">
                      {res.areaName || res.placeType} · {res.latitude.toFixed(6)}, {res.longitude.toFixed(6)}
                    </span>
                  </span>
                  {res.zipcode && (
                    <span className="shrink-0 rounded bg-[#168447]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#168447]">
                      {res.zipcode}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Map Canvas */}
          <div className="relative z-0 h-64 w-full shrink-0 overflow-hidden bg-slate-100 sm:h-80">
            <div ref={mapContainerRef} className="h-full w-full" />
            <div className="pointer-events-none absolute right-2 bottom-2 z-10 rounded-lg bg-white/95 px-2.5 py-1 font-mono text-[10px] font-semibold text-slate-700 shadow-xs">
              Pin: {lat.toFixed(6)}, {lon.toFixed(6)}
              {gpsAccuracyMeters !== null && ` · GPS ±${gpsAccuracyMeters} m`}
            </div>
          </div>

          {/* Resolved Address & Zipcode Footer */}
          <div className="space-y-3 border-t border-slate-200 bg-white p-4 text-xs">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="sm:col-span-8">
                <label className="mb-1 block font-semibold text-slate-700">
                  Selected Address {resolving ? "(Resolving…)" : ""}
                </label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Pinned address will appear here (editable)"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="mb-1 block font-semibold text-slate-700">
                  Delivery PIN code (verify)
                </label>
                <input
                  maxLength={6}
                  value={zipcode}
                  onChange={(e) => setZipcode(e.target.value)}
                  placeholder="6-digit PIN"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs font-bold"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className={`flex items-center gap-1.5 text-xs font-semibold ${
                  isZipServiceable ? "text-[#168447]" : "text-rose-700"
                }`}
              >
                {isZipServiceable ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      {isWithinRadius
                        ? zipcode
                          ? `Within ${effectiveRadiusKm} km of ${branchName} (${customerDistanceKm?.toFixed(1)} km)`
                          : `Within ${effectiveRadiusKm} km of ${branchName}; enter a PIN code`
                        : zipcode
                          ? `Serviceable by ${branchName} (${zipcode})`
                          : `Select or enter a zipcode served by ${branchName}`}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      {customerDistanceKm !== null
                        ? `${customerDistanceKm.toFixed(1)} km from ${branchName}; delivery radius is ${effectiveRadiusKm} km. Supported PINs: `
                        : `Zipcode ${zipcode} is not available from ${branchName}. Supported PINs: `}
                      {activeZips.map((z) => z.code).join(", ") || "None"}
                    </span>
                  </>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!address.trim()}
                  onClick={() =>
                    onConfirm({
                      latitude: lat,
                      longitude: lon,
                      address: address.trim(),
                      zipcode: zipcode.trim(),
                    })
                  }
                  className="rounded-xl bg-[#168447] px-4 py-2 font-bold text-white hover:bg-[#126b39] disabled:opacity-50"
                >
                  Confirm Map Location
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
