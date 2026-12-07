import { NextRequest, NextResponse } from "next/server";

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function formatOsrmInstruction(step: {
  name?: string;
  maneuver?: { type?: string; modifier?: string };
}): string {
  const type = step.maneuver?.type || "continue";
  const mod = step.maneuver?.modifier ? step.maneuver.modifier.replace(/_/g, " ") : "";
  const road = step.name ? ` onto ${step.name}` : "";

  if (type === "depart") return `Head ${mod || "straight"}${road}`;
  if (type === "arrive") return "Arrive at customer dropoff location";
  if (type === "turn") return `Turn ${mod || "ahead"}${road}`;
  if (type === "roundabout" || type === "rotary") return `Enter roundabout${road}`;
  if (type === "fork") return `Keep ${mod || "straight"}${road}`;
  if (type === "merge") return `Merge ${mod || ""}${road}`;
  return `${type.replace(/_/g, " ")} ${mod}${road}`.trim();
}

export async function GET(req: NextRequest) {
  const fromLat = Number(req.nextUrl.searchParams.get("fromLat"));
  const fromLon = Number(req.nextUrl.searchParams.get("fromLon"));
  const toLat = Number(req.nextUrl.searchParams.get("toLat"));
  const toLon = Number(req.nextUrl.searchParams.get("toLon"));
  const estimateOnly = req.nextUrl.searchParams.get("estimateOnly") === "1";

  if (
    !Number.isFinite(fromLat) ||
    !Number.isFinite(fromLon) ||
    !Number.isFinite(toLat) ||
    !Number.isFinite(toLon)
  ) {
    return NextResponse.json(
      { error: "Valid fromLat, fromLon, toLat, toLon are required" },
      { status: 400 }
    );
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLon},${fromLat};${toLon},${toLat}?overview=${estimateOnly ? "false" : "full"}&geometries=geojson&steps=${estimateOnly ? "false" : "true"}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "KiranaPro-ERP/1.0" },
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        code?: string;
        routes?: Array<{
          distance: number;
          duration: number;
          geometry?: { coordinates: [number, number][] };
          legs?: Array<{
            steps?: Array<{
              distance: number;
              duration: number;
              name?: string;
              maneuver?: { type?: string; modifier?: string; location?: [number, number] };
            }>;
          }>;
        }>;
      };

      const route = data.routes?.[0];
      if (route && estimateOnly) {
        return NextResponse.json({
          source: "osrm",
          distanceMeters: Math.round(route.distance),
          durationSeconds: Math.round(route.duration),
        });
      }
      if (route && route.geometry?.coordinates?.length) {
        const coordinates: [number, number][] = route.geometry.coordinates.map(
          ([lon, lat]) => [lat, lon]
        );
        const steps = (route.legs?.[0]?.steps ?? []).map((s) => ({
          instruction: formatOsrmInstruction(s),
          distanceMeters: Math.round(s.distance),
          durationSeconds: Math.round(s.duration),
          maneuverType: s.maneuver?.type || "continue",
          modifier: s.maneuver?.modifier || "",
        }));

        return NextResponse.json({
          source: "osrm",
          distanceMeters: Math.round(route.distance),
          durationSeconds: Math.round(route.duration),
          coordinates,
          steps,
        });
      }
    }
  } catch {
    // Fall back to direct route estimate below
  }

  const dist = Math.max(120, Math.round(haversineMeters(fromLat, fromLon, toLat, toLon)));
  const estDuration = Math.max(120, Math.round((dist / 1000 / 22) * 3600)); // ~22 km/h city speed
  if (estimateOnly) {
    return NextResponse.json({
      source: "fallback",
      distanceMeters: dist,
      durationSeconds: estDuration,
    });
  }
  return NextResponse.json({
    source: "fallback",
    distanceMeters: dist,
    durationSeconds: estDuration,
    coordinates: [
      [fromLat, fromLon],
      [toLat, toLon],
    ],
    steps: [
      {
        instruction: "Head toward customer dropoff location",
        distanceMeters: dist,
        durationSeconds: estDuration,
        maneuverType: "depart",
        modifier: "straight",
      },
      {
        instruction: "Arrive at customer dropoff location",
        distanceMeters: 0,
        durationSeconds: 0,
        maneuverType: "arrive",
        modifier: "",
      },
    ],
  });
}
