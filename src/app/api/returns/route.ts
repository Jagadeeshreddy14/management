import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";
import { returnCreateSchema } from "@/lib/validation/schemas";
import { processReturnInState } from "@/lib/server/store-engine";

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "pos:return");
    const storeId = resolveStoreIdForUser(
      user,
      req.nextUrl.searchParams.get("storeId"),
      state
    );
    const returns = state.returns
      .filter((r) => r.businessId === user.businessId && r.storeId === storeId)
      .slice(0, 60);
    return NextResponse.json({ returns, storeId });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = returnCreateSchema.parse(body);

    const record = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "pos:return");
      const storeId = resolveStoreIdForUser(user, parsed.storeId, state);
      return processReturnInState(state, user, { ...parsed, storeId });
    });

    return NextResponse.json({ returnRecord: record }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
