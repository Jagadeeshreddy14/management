import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { manageBranchZipcodeInState } from "@/lib/server/store-engine";

const zipcodeMutationSchema = z.object({
  storeId: z.string().min(1),
  action: z.enum(["add", "remove", "toggle_active", "set_restriction"]),
  code: z.string().optional(),
  areaName: z.string().optional(),
  deliveryChargePaise: z.number().int().min(0).optional(),
  restrictDeliveryToZipcodes: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const user = await getCurrentUserFromSession(state);
    if (!user) throw new HttpError(401, "Authentication required");

    const storeId = req.nextUrl.searchParams.get("storeId") || user.defaultStoreId;
    const branch = state.stores.find(
      (s) => s.id === storeId && s.businessId === user.businessId
    );
    if (!branch) throw new HttpError(404, "Store branch not found");

    return NextResponse.json({
      storeId: branch.id,
      restrictDeliveryToZipcodes: branch.restrictDeliveryToZipcodes,
      serviceableZipcodes: branch.serviceableZipcodes ?? [],
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = zipcodeMutationSchema.parse(body);

    const branch = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(
        await getCurrentUserFromSession(state),
        "settings:manage"
      );
      return manageBranchZipcodeInState(state, user, parsed);
    });

    return NextResponse.json({ branch });
  } catch (err) {
    return handleApiError(err);
  }
}
