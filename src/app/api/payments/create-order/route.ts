import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";
import { calculateOnlineOrderQuoteInState } from "@/lib/server/store-engine";
import { buildUpiPaymentUri } from "@/lib/server/payments";

const createOrderPaymentSchema = z.object({
  storeId: z.string().min(1),
  deliveryZipcode: z.string().regex(/^\d{5,6}$/, "Valid 5 or 6 digit zipcode required"),
  couponCode: z.string().max(32).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createOrderPaymentSchema.parse(body);

    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "storefront:order");
    const storeId = resolveStoreIdForUser(user, parsed.storeId, state);

    const quote = calculateOnlineOrderQuoteInState(state, user, {
      storeId,
      deliveryZipcode: parsed.deliveryZipcode,
      couponCode: parsed.couponCode,
      items: parsed.items,
    });

    const business = state.businesses.find((b) => b.id === user.businessId);
    const upiId = business?.upiId || "pavantraders@upi";
    const businessName = business?.name || "Pavan Traders";
    const reference = `PT${Date.now().toString().slice(-8)}${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;

    const upiUri = buildUpiPaymentUri({
      upiId,
      businessName,
      amountPaise: quote.grandTotalPaise,
      reference,
      note: `${quote.store.code} Grocery Order`,
    });

    const rzpKeyId = process.env.RAZORPAY_KEY_ID?.trim();
    const rzpSecret = process.env.RAZORPAY_KEY_SECRET?.trim();

    if (rzpKeyId && rzpSecret) {
      try {
        const authHeader = Buffer.from(`${rzpKeyId}:${rzpSecret}`).toString("base64");
        const res = await fetch("https://api.razorpay.com/v1/orders", {
          method: "POST",
          headers: {
            Authorization: `Basic ${authHeader}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: quote.grandTotalPaise,
            currency: "INR",
            receipt: reference,
            notes: {
              storeId: quote.store.id,
              customerId: user.id,
            },
          }),
        });
        if (res.ok) {
          const rzpOrder = (await res.json()) as { id: string; amount: number; currency: string };
          return NextResponse.json({
            mode: "razorpay",
            keyId: rzpKeyId,
            razorpayOrderId: rzpOrder.id,
            amountPaise: quote.grandTotalPaise,
            currency: "INR",
            reference,
            upiId,
            upiUri,
            businessName,
            customerName: user.name,
            customerEmail: user.email,
            customerPhone: user.phone,
          });
        }
      } catch (rzpErr) {
        console.warn("Razorpay order creation fallback to dynamic UPI QR:", rzpErr);
      }
    }

    return NextResponse.json({
      mode: "upi_qr",
      amountPaise: quote.grandTotalPaise,
      currency: "INR",
      reference,
      upiId,
      upiUri,
      businessName,
      customerName: user.name,
      customerEmail: user.email,
      customerPhone: user.phone,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
