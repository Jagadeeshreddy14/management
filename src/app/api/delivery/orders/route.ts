import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, toSafeUser } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { updateDeliveryOrderInState } from "@/lib/server/store-engine";
import { sendOrderMilestoneEmail } from "@/lib/server/email";

const deliveryActionSchema = z.object({
  orderId: z.string().min(1),
  action: z.enum(["assign", "accept", "reject", "advance", "deliver", "fail"]),
  deliveryPersonId: z.string().optional(),
  nextStatus: z
    .enum([
      "placed",
      "confirmed",
      "packing",
      "ready_for_pickup",
      "assigned",
      "picked_up",
      "out_for_delivery",
      "delivered",
      "cancelled",
      "rejected",
      "failed",
    ])
    .optional(),
  otp: z.string().optional(),
  collectedMethod: z.enum(["cash", "upi"]).optional(),
  reason: z.string().optional(),
});

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "delivery:view");

    const orders = state.deliveryOrders
      .filter((o) => o.businessId === user.businessId)
      .filter((o) =>
        user.role === "delivery_person"
          ? o.deliveryPersonId === user.id
          : true
      )
      .map((o) => ({
        ...o,
        // Never expose the secret customer OTP to delivery riders before they verify it
        deliveryOtp: user.role === "delivery_person" ? "****" : o.deliveryOtp,
      }));

    const riders = state.users
      .filter(
        (u) =>
          u.businessId === user.businessId &&
          u.role === "delivery_person" &&
          u.status === "active"
      )
      .map(toSafeUser);

    const stores = state.stores.filter((s) => s.businessId === user.businessId);

    return NextResponse.json({ orders, riders, stores });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = deliveryActionSchema.parse(body);

    const outcome = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(
        await getCurrentUserFromSession(state),
        "delivery:view"
      );
      const order = updateDeliveryOrderInState(state, user, parsed);
      const customerUser = state.users.find((u) => u.id === order.customerId);
      const business = state.businesses.find((b) => b.id === user.businessId);
      const branch = state.stores.find((s) => s.id === order.storeId);
      return {
        order,
        customerEmail: customerUser?.email,
        business,
        branch,
        products: state.products,
      };
    });

    let emailNotification:
      | { sent: boolean; provider: string; toEmail: string; message: string }
      | undefined;

    const targetEmail =
      outcome.order.status === "delivered"
        ? outcome.order.invoiceEmail || outcome.customerEmail
        : outcome.customerEmail;

    if (targetEmail && outcome.business) {
      try {
        const res = await sendOrderMilestoneEmail({
          toEmail: targetEmail,
          order: outcome.order,
          business: outcome.business,
          branch: outcome.branch,
          productsCatalog: outcome.products,
        });
        emailNotification = {
          sent: res.sent,
          provider: res.provider,
          toEmail: res.toEmail,
          message: res.message,
        };
      } catch (emailErr) {
        const errText = emailErr instanceof Error ? emailErr.message : String(emailErr);
        emailNotification = {
          sent: false,
          provider: "error",
          toEmail: targetEmail,
          message: `Milestone email skipped (${targetEmail}): ${errText}`,
        };
      }
    }

    return NextResponse.json({
      order: outcome.order,
      emailNotification,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
