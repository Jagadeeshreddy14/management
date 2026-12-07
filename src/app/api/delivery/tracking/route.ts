import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { updateDeliveryLiveLocationInState } from "@/lib/server/store-engine";

const trackingSchema = z.object({
  orderId: z.string().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const user = await getCurrentUserFromSession(state);
    if (!user) throw new HttpError(401, "Authentication required");

    const orderId = req.nextUrl.searchParams.get("orderId") || "";
    const order = state.deliveryOrders.find(
      (o) => o.id === orderId && o.businessId === user.businessId
    );
    if (!order) throw new HttpError(404, "Order not found");

    const authorized =
      user.role === "shop_owner" ||
      user.role === "super_admin" ||
      user.role === "store_manager" ||
      (user.role === "customer" && order.customerId === user.id) ||
      (user.role === "delivery_person" && order.deliveryPersonId === user.id);

    if (!authorized) throw new HttpError(403, "Forbidden");

    return NextResponse.json({
      orderId: order.id,
      status: order.status,
      liveLocation: order.liveLocation ?? null,
      arrivalNotifiedAt: order.arrivalNotifiedAt ?? null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = trackingSchema.parse(body);

    const updated = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(
        await getCurrentUserFromSession(state),
        "delivery:execute"
      );
      return updateDeliveryLiveLocationInState(state, user, parsed);
    });

    return NextResponse.json({
      orderId: updated.id,
      liveLocation: updated.liveLocation,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
