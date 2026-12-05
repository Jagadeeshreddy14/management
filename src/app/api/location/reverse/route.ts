import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const lat = Number(req.nextUrl.searchParams.get("lat"));
  const lon = Number(req.nextUrl.searchParams.get("lon"));

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return NextResponse.json({ error: "Valid lat and lon required" }, { status: 400 });
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lon)}&addressdetails=1`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "KiranaPro-ERP/1.0 (https://kiranapro.in)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return NextResponse.json({
        latitude: lat,
        longitude: lon,
        address: `GPS (${lat.toFixed(5)}, ${lon.toFixed(5)})`,
        zipcode: "",
        areaName: "",
        source: "gps_fallback",
      });
    }

    const data = (await res.json()) as {
      display_name?: string;
      address?: {
        postcode?: string;
        suburb?: string;
        neighbourhood?: string;
        city?: string;
        town?: string;
        village?: string;
      };
    };

    const rawPostcode = (data.address?.postcode || "").replace(/\s+/g, "");
    const areaName =
      data.address?.suburb ||
      data.address?.neighbourhood ||
      data.address?.city ||
      data.address?.town ||
      data.address?.village ||
      "";

    return NextResponse.json({
      latitude: lat,
      longitude: lon,
      address: data.display_name || `GPS (${lat.toFixed(5)}, ${lon.toFixed(5)})`,
      zipcode: rawPostcode,
      areaName,
      source: "nominatim",
    });
  } catch {
    return NextResponse.json({
      latitude: lat,
      longitude: lon,
      address: `GPS (${lat.toFixed(5)}, ${lon.toFixed(5)})`,
      zipcode: "",
      areaName: "",
      source: "gps_fallback",
    });
  }
}
