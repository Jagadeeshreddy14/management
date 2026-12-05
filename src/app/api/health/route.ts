import { NextResponse } from "next/server";
import { getDatabaseState, getStorageModeLabel } from "@/lib/server/repository";
import { isFirebaseClientConfigured } from "@/lib/firebase/client";

export async function GET() {
  const state = await getDatabaseState();
  return NextResponse.json({
    ok: true,
    app: "KiranaPro",
    version: "1.0.0",
    storageMode: getStorageModeLabel(),
    firebaseClientConfigured: isFirebaseClientConfigured(),
    businessesCount: state.businesses.length,
    timestamp: new Date().toISOString(),
  });
}
