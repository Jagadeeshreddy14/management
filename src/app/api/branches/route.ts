import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { branchSchema } from "@/lib/validation/schemas";
import { createStoreBranchInState } from "@/lib/server/store-engine";

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "dashboard:view");
    const branches = state.stores.filter((s) => s.businessId === user.businessId);
    return NextResponse.json({ branches });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = branchSchema.parse(body);

    const branch = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "settings:manage");
      return createStoreBranchInState(state, user, parsed);
    });

    return NextResponse.json({ branch }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
