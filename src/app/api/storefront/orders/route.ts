import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";
import {
  createOnlineDeliveryOrderInState,
  updateDeliveryOrderInState,
} from "@/lib/server/store-engine";

const placeOrderSchema = z.object({
  storeId: z.string().min(1),
  deliveryAddress: z.string().min(5).max(240),
  deliveryZipcode: z.string().regex(/^\d{5,6}$/, "Valid 5 or 6 digit zipcode required"),
  customerLocation: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
  deliveryInstructions: z.string().max(200).optional(),
  paymentMethod: z.enum(["cod", "upi_on_delivery", "prepaid_online"]),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "storefront:view");

    const orders = state.deliveryOrders
      .filter((o) => o.businessId === user.businessId)
      .filter((o) =>
        user.role === "customer" ? o.customerId === user.id : true
      );

    return NextResponse.json({ orders });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = placeOrderSchema.parse(body);

    const order = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(
        await getCurrentUserFromSession(state),
        "storefront:order"
      );
      const storeId = resolveStoreIdForUser(user, parsed.storeId, state);
      return createOnlineDeliveryOrderInState(state, user, { ...parsed, storeId });
    });

    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const orderId = String(body?.orderId || "");
    const reason = typeof body?.reason === "string" ? body.reason : "Cancelled by customer";

    const order = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(
        await getCurrentUserFromSession(state),
        "storefront:order"
      );
      return updateDeliveryOrderInState(state, user, {
        orderId,
        action: "cancel",
        reason,
      });
    });

    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}
