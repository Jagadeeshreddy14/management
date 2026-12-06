import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState } from "@/lib/server/repository";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { HttpError } from "@/lib/server/auth";
import { readDeliveryProofImage } from "@/lib/server/delivery-proof-storage";

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const user = await getCurrentUserFromSession(state);
    if (!user) throw new HttpError(401, "Authentication required");

    const orderId = req.nextUrl.searchParams.get("orderId") || "";
    const index = Number(req.nextUrl.searchParams.get("index"));
    if (!Number.isInteger(index) || index < 0 || index > 2) {
      throw new HttpError(400, "Invalid delivery photo index");
    }

    const order = state.deliveryOrders.find(
      (item) => item.id === orderId && item.businessId === user.businessId
    );
    if (!order) throw new HttpError(404, "Delivery order not found");

    const authorized =
      user.role === "shop_owner" ||
      user.role === "super_admin" ||
      user.role === "store_manager" ||
      (user.role === "customer" && order.customerId === user.id) ||
      (user.role === "delivery_person" && order.deliveryPersonId === user.id);
    if (!authorized) throw new HttpError(403, "Forbidden");

    const key = order.pickupProofImages?.[index];
    if (!key) throw new HttpError(404, "Pickup photo not found");

    const image = await readDeliveryProofImage(key);
    return new NextResponse(new Uint8Array(image), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
