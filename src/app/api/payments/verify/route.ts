import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import {
  signPaymentProofToken,
  verifyRazorpayPaymentSignature,
} from "@/lib/server/payments";

const verifyPaymentSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("razorpay"),
    amountPaise: z.number().int().positive(),
    razorpayOrderId: z.string().min(4),
    razorpayPaymentId: z.string().min(4),
    razorpaySignature: z.string().min(10),
  }),
  z.object({
    provider: z.literal("upi_qr"),
    amountPaise: z.number().int().positive(),
    reference: z.string().min(4),
    transactionId: z
      .string()
      .trim()
      .min(6, "Enter valid 6-24 character UPI UTR / transaction reference")
      .max(40),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = verifyPaymentSchema.parse(body);

    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "storefront:order");

    if (parsed.provider === "razorpay") {
      const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
      if (!secret) {
        throw new HttpError(400, "Razorpay verification secret is not configured");
      }
      const ok = verifyRazorpayPaymentSignature({
        orderId: parsed.razorpayOrderId,
        paymentId: parsed.razorpayPaymentId,
        signature: parsed.razorpaySignature,
        secret,
      });
      if (!ok) {
        throw new HttpError(400, "Invalid Razorpay payment signature");
      }

      const proofToken = signPaymentProofToken({
        businessId: user.businessId,
        userId: user.id,
        amountPaise: parsed.amountPaise,
        provider: "razorpay",
        paymentOrderId: parsed.razorpayOrderId,
        transactionId: parsed.razorpayPaymentId,
      });

      return NextResponse.json({
        verified: true,
        provider: "razorpay",
        paymentOrderId: parsed.razorpayOrderId,
        transactionId: parsed.razorpayPaymentId,
        proofToken,
      });
    }

    const txnId = parsed.transactionId.toUpperCase();
    const proofToken = signPaymentProofToken({
      businessId: user.businessId,
      userId: user.id,
      amountPaise: parsed.amountPaise,
      provider: "upi_qr",
      paymentOrderId: parsed.reference,
      transactionId: txnId,
    });

    return NextResponse.json({
      verified: true,
      provider: "upi_qr",
      paymentOrderId: parsed.reference,
      transactionId: txnId,
      proofToken,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
