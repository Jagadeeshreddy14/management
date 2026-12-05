import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { branchUpdateSchema } from "@/lib/validation/schemas";
import {
  deleteStoreBranchInState,
  updateStoreBranchInState,
} from "@/lib/server/store-engine";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "dashboard:view");
    const store = state.stores.find(
      (s) => s.id === id && s.businessId === user.businessId
    );
    if (!store) throw new HttpError(404, "Store not found");
    return NextResponse.json({ store });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = branchUpdateSchema.parse(body);

    const store = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "settings:manage");
      return updateStoreBranchInState(state, user, id, parsed);
    });

    return NextResponse.json({ store });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const deleted = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "settings:manage");
      return deleteStoreBranchInState(state, user, id);
    });

    return NextResponse.json({ deletedStoreId: deleted.id, store: deleted });
  } catch (err) {
    return handleApiError(err);
  }
}
