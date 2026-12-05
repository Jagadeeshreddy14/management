import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";
import { saleCreateSchema } from "@/lib/validation/schemas";
import { createSaleInState } from "@/lib/server/store-engine";

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "pos:bill");
    const storeIdParam = req.nextUrl.searchParams.get("storeId");
    const statusFilter = req.nextUrl.searchParams.get("status");
    const allStores = req.nextUrl.searchParams.get("allStores") === "true";

    const storeId = resolveStoreIdForUser(user, storeIdParam, state);

    const sales = state.sales
      .filter((s) => s.businessId === user.businessId)
      .filter((s) => (allStores ? true : s.storeId === storeId))
      .filter((s) => (statusFilter ? s.status === statusFilter : true))
      .slice(0, 100);

    return NextResponse.json({ sales, storeId });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = saleCreateSchema.parse(body);

    const result = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "pos:bill");
      const storeId = resolveStoreIdForUser(user, parsed.storeId, state);
      return createSaleInState(state, user, { ...parsed, storeId });
    });

    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
