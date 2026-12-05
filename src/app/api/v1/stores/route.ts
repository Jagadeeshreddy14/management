import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, toSafeUser } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { branchSchema } from "@/lib/validation/schemas";
import { createStoreBranchInState } from "@/lib/server/store-engine";

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "dashboard:view");
    const stores = state.stores.filter((s) => s.businessId === user.businessId);
    const managers = state.users
      .filter(
        (u) =>
          u.businessId === user.businessId &&
          u.status === "active" &&
          (u.role === "store_manager" || u.role === "shop_owner")
      )
      .map(toSafeUser);

    return NextResponse.json({
      stores,
      managers,
      summary: {
        total: stores.length,
        acceptingOrders: stores.filter((s) => s.isActive && s.acceptsOrders).length,
        inactive: stores.filter((s) => !s.isActive || !s.acceptsOrders).length,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = branchSchema.parse(body);

    const store = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "settings:manage");
      return createStoreBranchInState(state, user, parsed);
    });

    return NextResponse.json({ store }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
