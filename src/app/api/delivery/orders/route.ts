import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError, toSafeUser } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { updateDeliveryOrderInState } from "@/lib/server/store-engine";
import { sendOrderMilestoneEmail } from "@/lib/server/email";
import {
  deleteDeliveryProofImages,
  saveDeliveryProofImages,
} from "@/lib/server/delivery-proof-storage";
import type { Business, DeliveryOrder, Product, StoreBranch } from "@/types/domain";

const deliveryActionSchema = z.object({
  orderId: z.string().min(1),
  action: z.enum([
    "assign",
    "accept",
    "reject",
    "advance",
    "pickup_proof",
    "arrived",
    "deliver",
    "fail",
  ]),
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
  pickupProofImages: z
    .array(z.string().max(800_100))
    .min(1)
    .max(3)
    .optional(),
});

function handleDeliveryOrdersError(error: unknown, method: "GET" | "PATCH") {
  const response = handleApiError(error);
  if (response.status >= 500) {
    console.error(`${method} /api/delivery/orders failed:`, error);
  }
  return response;
}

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
      .map((o) => {
        const { pickupProofImages, ...order } = o;
        return {
          ...order,
          pickupProofCount: pickupProofImages?.length ?? 0,
          // Never expose the secret customer OTP to delivery riders before they verify it
          deliveryOtp:
            user.role === "delivery_person" || o.paymentMethod !== "prepaid_online"
              ? "****"
              : o.deliveryOtp,
        };
      });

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
    return handleDeliveryOrdersError(err, "GET");
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = deliveryActionSchema.parse(body);

    let uploadedKeys: string[] = [];
    let replacedProofKeys: string[] = [];
    if (parsed.action === "pickup_proof") {
      if (!parsed.pickupProofImages) {
        throw new HttpError(400, "Pickup photos are required");
      }
      const state = await getDatabaseState();
      const user = assertAuthorized(
        await getCurrentUserFromSession(state),
        "delivery:execute"
      );
      const order = state.deliveryOrders.find(
        (item) => item.id === parsed.orderId && item.businessId === user.businessId
      );
      if (!order) throw new HttpError(404, "Delivery order not found");
      if (user.role === "delivery_person" && order.deliveryPersonId !== user.id) {
        throw new HttpError(403, "This order is not assigned to you");
      }
      if (order.status !== "picked_up") {
        throw new HttpError(400, "Pickup photos can only be uploaded after pickup");
      }
      replacedProofKeys = order.pickupProofImages ?? [];

      uploadedKeys = await saveDeliveryProofImages(
        parsed.pickupProofImages,
        user.businessId,
        order.id
      );
    }

    let outcome: {
      order: DeliveryOrder;
      customerEmail?: string;
      business: Business | undefined;
      branch: StoreBranch | undefined;
      products: Product[];
    };
    try {
      outcome = await mutateDatabaseState(async (state) => {
        const user = assertAuthorized(
          await getCurrentUserFromSession(state),
          "delivery:view"
        );
        const order = updateDeliveryOrderInState(state, user, {
          ...parsed,
          pickupProofImages:
            parsed.action === "pickup_proof" ? uploadedKeys : undefined,
        });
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
    } catch (error) {
      if (uploadedKeys.length) {
        try {
          await deleteDeliveryProofImages(uploadedKeys);
        } catch (cleanupError) {
          console.error("Could not clean up rejected delivery photo upload:", cleanupError);
        }
      }
      throw error;
    }

    if (replacedProofKeys.length) {
      try {
        await deleteDeliveryProofImages(replacedProofKeys);
      } catch (cleanupError) {
        console.error("Could not remove replaced delivery photos:", cleanupError);
      }
    }

    let emailNotification:
      | { sent: boolean; provider: string; toEmail: string; message: string }
      | undefined;

    const targetEmail =
      outcome.order.status === "delivered"
        ? outcome.order.invoiceEmail || outcome.customerEmail
        : outcome.customerEmail;

    if (parsed.action !== "pickup_proof" && targetEmail && outcome.business) {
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

    const { pickupProofImages, ...order } = outcome.order;
    return NextResponse.json({
      order: {
        ...order,
        pickupProofCount: pickupProofImages?.length ?? 0,
      },
      emailNotification,
    });
  } catch (err) {
    return handleDeliveryOrdersError(err, "PATCH");
  }
}
