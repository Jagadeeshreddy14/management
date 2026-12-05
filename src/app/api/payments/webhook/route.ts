import { NextRequest, NextResponse } from "next/server";
import { mutateDatabaseState } from "@/lib/server/repository";
import { verifyRazorpayWebhookSignature } from "@/lib/server/payments";
import { appendAudit } from "@/lib/server/store-engine";

export async function POST(req: NextRequest) {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    const rawBody = await req.text();

    if (webhookSecret) {
      const signature = req.headers.get("x-razorpay-signature") || "";
      if (
        !verifyRazorpayWebhookSignature({
          rawBody,
          signature,
          webhookSecret,
        })
      ) {
        return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
      }
    }

    const event = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id: string;
            order_id?: string;
            amount?: number;
            status?: string;
          };
        };
      };
    };

    const entity = event.payload?.payment?.entity;
    if (
      (event.event === "payment.captured" || event.event === "order.paid") &&
      entity?.id
    ) {
      const now = new Date().toISOString();
      await mutateDatabaseState(async (state) => {
        const order = state.deliveryOrders.find(
          (o) =>
            (entity.order_id && o.paymentOrderId === entity.order_id) ||
            o.paymentTransactionId === entity.id
        );
        if (order) {
          order.paymentCollected = true;
          order.collectedMethod = "upi";
          order.paymentProvider = "razorpay";
          order.paymentTransactionId = entity.id;
          order.paidAt = order.paidAt || now;
          order.updatedAt = now;
          appendAudit(state, {
            businessId: order.businessId,
            storeId: order.storeId,
            user: {
              id: "webhook_razorpay",
              name: "Razorpay Webhook",
              role: "super_admin",
            },
            action: "PAYMENT_WEBHOOK_CAPTURED",
            entity: "delivery_order",
            entityId: order.id,
            details: `${order.orderNumber} payment captured (${entity.id})`,
          });
        }
      });
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Payment webhook error:", err);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 400 });
  }
}
