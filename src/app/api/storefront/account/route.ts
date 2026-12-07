import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import {
  getOrCreateCustomerProfileForUser,
  updateCustomerAccountInState,
} from "@/lib/server/store-engine";
import { optionalPostalCodeSchema } from "@/lib/validation/schemas";

const accountMutationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_profile"),
    name: z.string().trim().min(2).max(80),
  }),
  z.object({
    action: z.literal("add_address"),
    label: z.enum(["Home", "Work", "Other"]),
    address: z.string().min(5).max(240),
    zipcode: optionalPostalCodeSchema,
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  }),
  z.object({
    action: z.literal("update_address"),
    addressId: z.string().min(1),
    label: z.enum(["Home", "Work", "Other"]),
    address: z.string().min(5).max(240),
    zipcode: optionalPostalCodeSchema,
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  }),
  z.object({
    action: z.literal("remove_address"),
    addressId: z.string().min(1),
  }),
  z.object({
    action: z.literal("toggle_wishlist"),
    productId: z.string().min(1),
  }),
  z.object({
    action: z.literal("create_subscription"),
    storeId: z.string().min(1),
    productId: z.string().min(1),
    quantity: z.number().int().positive(),
    frequency: z.enum(["daily", "weekly", "monthly"]),
    deliveryAddress: z.string().min(5).max(240),
    deliveryZipcode: optionalPostalCodeSchema,
    customerLocation: z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      })
      .optional(),
    onlinePayment: z.object({
      provider: z.enum(["razorpay", "phonepe"]),
      paymentOrderId: z.string().optional(),
      transactionId: z.string().min(4),
      proofToken: z.string().min(10),
    }),
  }),
  z.object({
    action: z.literal("update_subscription"),
    subscriptionId: z.string().min(1),
    mode: z.enum(["pause", "resume", "skip_next", "update_qty"]),
    quantity: z.number().int().positive().optional(),
  }),
]).superRefine((input, ctx) => {
  if (
    (input.action === "add_address" || input.action === "update_address") &&
    (input.latitude === undefined) !== (input.longitude === undefined)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["longitude"],
      message: "Map coordinates must include both latitude and longitude",
    });
  }
});

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(
      await getCurrentUserFromSession(state),
      "storefront:view"
    );
    const profile = getOrCreateCustomerProfileForUser(state, user);
    const orders = state.deliveryOrders.filter(
      (o) => o.businessId === user.businessId && o.customerId === user.id
    );
    return NextResponse.json({
      profile,
      savedAddresses: profile.savedAddresses ?? [],
      wishlistProductIds: profile.wishlistProductIds ?? [],
      subscriptions: profile.subscriptions ?? [],
      paymentHistory: orders.map((o) => ({
        orderId: o.id,
        orderNumber: o.orderNumber,
        amountPaise: o.grandTotalPaise,
        method: o.paymentMethod,
        paid: o.paymentCollected,
        status: o.status,
        createdAt: o.createdAt,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = accountMutationSchema.parse(body);

    const profile = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(
        await getCurrentUserFromSession(state),
        "storefront:order"
      );
      return updateCustomerAccountInState(state, user, parsed);
    });

    return NextResponse.json({
      profile,
      savedAddresses: profile.savedAddresses ?? [],
      wishlistProductIds: profile.wishlistProductIds ?? [],
      subscriptions: profile.subscriptions ?? [],
    });
  } catch (err) {
    return handleApiError(err);
  }
}
