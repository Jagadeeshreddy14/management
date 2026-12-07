import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getDatabaseState } from "@/lib/server/repository";
import {
  getSessionPayloadFromCookies,
  HttpError,
  toSafeUser,
} from "@/lib/server/auth";
import type { SafeUser } from "@/types/domain";
import type { DatabaseState } from "@/lib/server/seed";

export async function getCurrentUserFromSession(
  stateOverride?: DatabaseState
): Promise<SafeUser | null> {
  const payload = await getSessionPayloadFromCookies();
  if (!payload) return null;
  const state = stateOverride ?? (await getDatabaseState());
  const user = state.users.find(
    (u) => u.id === payload.userId && u.businessId === payload.businessId
  );
  if (!user || user.status !== "active") return null;
  if ((user.sessionVersion ?? 0) !== (payload.sessionVersion ?? 0)) return null;
  return toSafeUser(user);
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
      { status: 400 }
    );
  }
  if (
    err instanceof Error &&
    err.message.includes("Firestore has already been initialized")
  ) {
    return NextResponse.json(
      { error: "Store data is temporarily unavailable. Please try again." },
      { status: 503 }
    );
  }
  console.error("Unhandled API error", err);
  return NextResponse.json(
    { error: "The request could not be completed. Please try again." },
    { status: 500 }
  );
}

export function resolveStoreIdForUser(
  user: SafeUser,
  requestedStoreId: string | null | undefined,
  state: DatabaseState
): string {
  const bizStores = state.stores.filter(
    (s) => s.businessId === user.businessId && s.isActive
  );
  if (requestedStoreId) {
    const allowed =
      user.role === "shop_owner" ||
      user.role === "super_admin" ||
      user.role === "customer" ||
      user.storeIds.includes(requestedStoreId);
    const exists = bizStores.some((s) => s.id === requestedStoreId);
    if (!allowed || !exists) {
      throw new HttpError(403, "Access denied to requested branch");
    }
    return requestedStoreId;
  }
  return user.defaultStoreId || bizStores[0]?.id || "";
}
