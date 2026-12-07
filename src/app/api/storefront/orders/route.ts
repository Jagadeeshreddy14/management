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
import { deliveryOrderToInvoiceSale } from "@/lib/invoice";
import { sendInvoiceEmail } from "@/lib/server/email";
import type { SaleRecord } from "@/types/domain";
import { optionalPostalCodeSchema } from "@/lib/validation/schemas";

const placeOrderSchema = z.object({
  storeId: z.string().min(1),
  deliveryAddress: z.string().min(5).max(240),
  deliveryZipcode: optionalPostalCodeSchema,
  customerLocation: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
  deliveryInstructions: z.string().max(200).optional(),
  couponCode: z.string().max(32).optional(),
  invoiceEmail: z.string().email("Valid invoice email required").optional(),
  paymentMethod: z.enum(["cod", "upi_on_delivery", "prepaid_online"]),
  onlinePayment: z
    .object({
      provider: z.enum(["razorpay", "phonepe", "upi_qr"]),
      paymentOrderId: z.string().optional(),
      transactionId: z.string().min(4),
      proofToken: z.string().min(10),
    })
    .optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

const rateOrderSchema = z.object({
  action: z.literal("rate"),
  orderId: z.string().min(1),
  orderRating: z.number().int().min(1).max(5),
  deliveryPersonRating: z.number().int().min(1).max(5).optional(),
  feedback: z.string().max(300).optional(),
});

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "storefront:view");

    const orders = state.deliveryOrders
      .filter((o) => o.businessId === user.businessId)
      .filter((o) =>
        user.role === "customer" ? o.customerId === user.id : true
      )
      .map((o) => {
        const { pickupProofImages, ...order } = o;
        return {
          ...order,
          deliveryOtp:
            o.paymentMethod === "prepaid_online" ? o.deliveryOtp : "",
          pickupProofCount: pickupProofImages?.length ?? 0,
        };
      });

    const stores = state.stores.filter((s) => s.businessId === user.businessId);
    const business = state.businesses.find((b) => b.id === user.businessId);

    const invoicesByOrderId: Record<string, SaleRecord> = {};
    if (business) {
      for (const ord of orders) {
        const branch = stores.find((s) => s.id === ord.storeId);
        invoicesByOrderId[ord.id] = deliveryOrderToInvoiceSale(
          ord,
          business,
          state.products,
          branch
        );
      }
    }

    return NextResponse.json({ orders, stores, business, invoicesByOrderId });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = placeOrderSchema.parse(body);

    const created = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(
        await getCurrentUserFromSession(state),
        "storefront:order"
      );
      const storeId = resolveStoreIdForUser(user, parsed.storeId, state);
      const order = createOnlineDeliveryOrderInState(state, user, { ...parsed, storeId });
      const business = state.businesses.find((b) => b.id === user.businessId);
      const branch = state.stores.find((s) => s.id === order.storeId);
      const saleInvoice = business
        ? deliveryOrderToInvoiceSale(order, business, state.products, branch)
        : undefined;
      return {
        order: {
          ...order,
          deliveryOtp:
            order.paymentMethod === "prepaid_online" ? order.deliveryOtp : "",
          pickupProofImages: undefined,
          pickupProofCount: order.pickupProofImages?.length ?? 0,
        },
        business,
        branch,
        saleInvoice,
        customerEmail: user.email,
      };
    });

    let emailNotification:
      | { sent: boolean; provider: string; toEmail: string; message: string }
      | undefined;

    const targetEmail = created.order.invoiceEmail || created.customerEmail;

    if (targetEmail && created.business && created.saleInvoice) {
      try {
        const emailResult = await sendInvoiceEmail({
          toEmail: targetEmail,
          sale: created.saleInvoice,
          business: created.business,
          branch: created.branch,
        });
        emailNotification = {
          sent: emailResult.sent,
          provider: emailResult.provider,
          toEmail: emailResult.toEmail,
          message: emailResult.message,
        };
      } catch (emailErr) {
        const errText = emailErr instanceof Error ? emailErr.message : String(emailErr);
        console.warn("Order invoice email dispatch failed:", errText);
        emailNotification = {
          sent: false,
          provider: "error",
          toEmail: targetEmail,
          message: `Invoice email skipped (${targetEmail}): ${errText}`,
        };
      }
    }

    return NextResponse.json(
      {
        order: created.order,
        invoice: created.saleInvoice,
        emailNotification,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    if (body?.action === "rate") {
      const parsed = rateOrderSchema.parse(body);
      const order = await mutateDatabaseState(async (state) => {
        const user = assertAuthorized(
          await getCurrentUserFromSession(state),
          "storefront:order"
        );
        return updateDeliveryOrderInState(state, user, parsed);
      });

      return NextResponse.json({
        orderId: order.id,
        customerRating: order.customerRating,
      });
    }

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

    return NextResponse.json({
      order: {
        ...order,
        deliveryOtp:
          order.paymentMethod === "prepaid_online" ? order.deliveryOtp : "",
        pickupProofImages: undefined,
        pickupProofCount: order.pickupProofImages?.length ?? 0,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
