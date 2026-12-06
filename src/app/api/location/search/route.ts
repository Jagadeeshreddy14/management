import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const rawQuery = (req.nextUrl.searchParams.get("q") || "").trim();
  const compactQuery = rawQuery.replace(/[\s-]/g, "");
  const isPincodeQuery = /^\d{6}$/.test(compactQuery);
  const q = isPincodeQuery ? compactQuery : rawQuery;
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const lat = Number(req.nextUrl.searchParams.get("lat"));
  const lon = Number(req.nextUrl.searchParams.get("lon"));

  try {
    const params = new URLSearchParams({
      format: "jsonv2",
      addressdetails: "1",
      limit: "8",
      countrycodes: "in",
    });
    if (isPincodeQuery) {
      params.set("postalcode", q);
    } else {
      params.set("q", q);
    }
    if (
      !isPincodeQuery &&
      Number.isFinite(lat) &&
      lat >= -90 &&
      lat <= 90 &&
      Number.isFinite(lon) &&
      lon >= -180 &&
      lon <= 180
    ) {
      params.set("viewbox", `${lon - 0.1},${lat + 0.1},${lon + 0.1},${lat - 0.1}`);
    }
    const url = `https://nominatim.openstreetmap.org/search?${params.toString()}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "KiranaPro-ERP/1.0 (https://kiranapro.in)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: "Location search is temporarily unavailable" },
        { status: 502 }
      );
    }

    const raw = (await res.json()) as Array<{
      display_name: string;
      lat: string;
      lon: string;
      type?: string;
      address?: {
        postcode?: string;
        suburb?: string;
        neighbourhood?: string;
        city?: string;
        town?: string;
        village?: string;
      };
    }>;

    const results = raw.map((item) => ({
      displayName: item.display_name,
      latitude: Number(item.lat),
      longitude: Number(item.lon),
      zipcode: (item.address?.postcode || (isPincodeQuery ? q : "")).replace(/\s+/g, ""),
      areaName:
        item.address?.neighbourhood ||
        item.address?.suburb ||
        item.address?.town ||
        item.address?.city ||
        item.address?.village ||
        "",
      placeType: item.type || "place",
    }));

    return NextResponse.json({ results });
  } catch (error) {
    console.error("Location search failed", error);
    return NextResponse.json(
      { error: "Location search is temporarily unavailable" },
      { status: 502 }
    );
  }
}
