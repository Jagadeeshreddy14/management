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
import { getApplicationOrigin } from "@/lib/server/application-origin";
import { calculateOnlineOrderQuoteInState } from "@/lib/server/store-engine";
import {
  buildUpiPaymentUri,
  createPhonePeMerchantOrderId,
} from "@/lib/server/payments";
import { HttpError } from "@/lib/server/auth";
import { createPhonePeCheckout, getPhonePeConfig } from "@/lib/server/phonepe";
import {
  getDeliveryRadiusKm,
  getDistanceKm,
  isDeliveryLocationServiceable,
} from "@/lib/delivery-coverage";
import { optionalPostalCodeSchema } from "@/lib/validation/schemas";

const createOrderPaymentSchema = z.union([
  z.object({
    purpose: z.literal("subscription"),
    storeId: z.string().min(1),
    deliveryZipcode: optionalPostalCodeSchema,
    customerLocation: z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      })
      .optional(),
    productId: z.string().min(1),
    quantity: z.number().int().positive(),
    frequency: z.enum(["daily", "weekly", "monthly"]),
  }),
  z.object({
    purpose: z.literal("order").optional(),
    storeId: z.string().min(1),
    deliveryZipcode: optionalPostalCodeSchema,
    customerLocation: z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      })
      .optional(),
    couponCode: z.string().max(32).optional(),
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          quantity: z.number().int().positive(),
        })
      )
      .min(1),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createOrderPaymentSchema.parse(body);

    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "storefront:order");
    const storeId = resolveStoreIdForUser(user, parsed.storeId, state);
    const isSubscription = parsed.purpose === "subscription";
    const store = state.stores.find((branch) => branch.id === storeId);
    let amountPaise: number;

    if (parsed.purpose === "subscription") {
      if (!store) throw new HttpError(404, "Store branch not found");
      const storeLocation =
        store.latitude !== undefined && store.longitude !== undefined
          ? { latitude: store.latitude, longitude: store.longitude }
          : undefined;
      const isServiceable = isDeliveryLocationServiceable({
        storeLocation,
        customerLocation: parsed.customerLocation,
        radiusKm: store.deliverySettings?.radiusKm,
      });
      if (!isServiceable) {
        if (!storeLocation) {
          throw new HttpError(
            400,
            `Delivery is unavailable because ${store.name} has no map location configured. Contact the store.`
          );
        }
        const distanceKm = getDistanceKm(storeLocation, parsed.customerLocation);
        if (distanceKm === null) {
          throw new HttpError(
            400,
            "Detect your location or set it on the map to check delivery coverage."
          );
        }
        throw new HttpError(
          400,
          `Delivery location is ${distanceKm.toFixed(1)} km from ${store.name}, outside its ${getDeliveryRadiusKm(store.deliverySettings?.radiusKm)} km delivery radius`
        );
      }
      const product = state.products.find(
        (item) =>
          item.id === parsed.productId &&
          item.businessId === user.businessId &&
          item.isActive &&
          !item.deletedAt
      );
      if (!product) throw new HttpError(404, "Subscription product not found");
      amountPaise = product.sellingPricePaise * parsed.quantity;
      if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
        throw new HttpError(400, "Invalid subscription plan amount");
      }
    } else {
      const quote = calculateOnlineOrderQuoteInState(state, user, {
        storeId,
        deliveryZipcode: parsed.deliveryZipcode,
        customerLocation: parsed.customerLocation,
        couponCode: parsed.couponCode,
        items: parsed.items,
      });
      amountPaise = quote.grandTotalPaise;
    }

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
      amountPaise,
      reference,
      note: isSubscription ? `Subscription ${reference}` : `${store?.code} Grocery Order`,
    });

    const rzpKeyId = process.env.RAZORPAY_KEY_ID?.trim();
    const rzpSecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    const preferredGateway = process.env.PAYMENT_GATEWAY?.trim().toLowerCase() || "phonepe";
    const phonepeConfig = getPhonePeConfig();

    if (preferredGateway !== "phonepe" && preferredGateway !== "razorpay") {
      throw new HttpError(500, "PAYMENT_GATEWAY must be set to phonepe or razorpay");
    }
    if (preferredGateway === "phonepe" && !phonepeConfig) {
      throw new HttpError(503, "PhonePe is selected but its credentials are not configured");
    }

    const usePhonePe = preferredGateway === "phonepe" && Boolean(phonepeConfig);

    if (usePhonePe) {
      const merchantOrderId = createPhonePeMerchantOrderId({
        businessId: user.businessId,
        userId: user.id,
        amountPaise,
      });
      const returnUrl = new URL(
        "/payments/phonepe/return",
        getApplicationOrigin(req.nextUrl.origin)
      );
      returnUrl.searchParams.set("merchantOrderId", merchantOrderId);

      try {
        const phonepeRedirectUrl = await createPhonePeCheckout({
          merchantOrderId,
          amountPaise,
          redirectUrl: returnUrl.toString(),
          message: `${isSubscription ? "Subscription plan" : "Grocery order"} ${reference}`,
        });
        return NextResponse.json({
          mode: "phonepe",
          purpose: isSubscription ? "subscription" : "order",
          phonepeMerchantOrderId: merchantOrderId,
          phonepeRedirectUrl,
          amountPaise,
          currency: "INR",
          reference,
          upiId,
          upiUri,
          businessName,
          customerName: user.name,
          customerEmail: user.email,
          customerPhone: user.phone,
        });
      } catch (phonepeError) {
        if (preferredGateway === "phonepe" || isSubscription) throw phonepeError;
        console.warn("PhonePe checkout creation failed; falling back to another payment method");
      }
    }

    if (preferredGateway === "razorpay" && rzpKeyId && rzpSecret) {
      try {
        const authHeader = Buffer.from(`${rzpKeyId}:${rzpSecret}`).toString("base64");
        const res = await fetch("https://api.razorpay.com/v1/orders", {
          method: "POST",
          headers: {
            Authorization: `Basic ${authHeader}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency: "INR",
            receipt: reference,
            notes: {
              storeId,
              customerId: user.id,
              purpose: isSubscription ? "subscription" : "order",
            },
          }),
        });
        if (res.ok) {
          const rzpOrder = (await res.json()) as { id: string; amount: number; currency: string };
          return NextResponse.json({
            mode: "razorpay",
            purpose: isSubscription ? "subscription" : "order",
            keyId: rzpKeyId,
            razorpayOrderId: rzpOrder.id,
            amountPaise,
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

    if (isSubscription) {
      throw new HttpError(
        503,
        "Subscription checkout requires configured PhonePe or Razorpay credentials"
      );
    }

    return NextResponse.json({
      mode: "upi_qr",
      purpose: "order",
      amountPaise,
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
