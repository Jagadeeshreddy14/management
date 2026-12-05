import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import {
  signPaymentProofToken,
  verifyPhonePeMerchantOrderId,
  verifyRazorpayPaymentSignature,
} from "@/lib/server/payments";
import { fetchPhonePeOrderStatus } from "@/lib/server/phonepe";

const verifyPaymentSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("razorpay"),
    amountPaise: z.number().int().positive(),
    razorpayOrderId: z.string().min(4),
    razorpayPaymentId: z.string().min(4),
    razorpaySignature: z.string().min(10),
  }),
  z.object({
    provider: z.literal("phonepe"),
    merchantOrderId: z.string().min(20).max(63),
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

      const keyId = process.env.RAZORPAY_KEY_ID?.trim();
      if (!keyId) {
        throw new HttpError(503, "Razorpay API credentials are not configured");
      }
      const authHeader = Buffer.from(`${keyId}:${secret}`).toString("base64");
      const paymentResponse = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(parsed.razorpayPaymentId)}`,
        { headers: { Authorization: `Basic ${authHeader}` }, cache: "no-store" }
      );
      if (!paymentResponse.ok) {
        throw new HttpError(502, "Could not confirm payment status with Razorpay");
      }
      const paymentDetails = (await paymentResponse.json()) as {
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
      };
      if (
        paymentDetails.order_id !== parsed.razorpayOrderId ||
        paymentDetails.amount !== parsed.amountPaise ||
        paymentDetails.currency !== "INR" ||
        paymentDetails.status !== "captured"
      ) {
        throw new HttpError(400, "Razorpay has not captured the expected payment amount");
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

    if (parsed.provider === "phonepe") {
      const claims = verifyPhonePeMerchantOrderId({
        merchantOrderId: parsed.merchantOrderId,
        businessId: user.businessId,
        userId: user.id,
      });
      if (!claims) {
        throw new HttpError(400, "PhonePe payment reference is invalid or expired");
      }

      const phonepeOrder = await fetchPhonePeOrderStatus(parsed.merchantOrderId);
      if (phonepeOrder.state !== "COMPLETED" || phonepeOrder.amount !== claims.amountPaise) {
        throw new HttpError(400, "PhonePe has not confirmed this payment");
      }

      const transactionId =
        phonepeOrder.paymentDetails?.find((payment) => payment.state === "COMPLETED")
          ?.transactionId || parsed.merchantOrderId;
      const proofToken = signPaymentProofToken({
        businessId: user.businessId,
        userId: user.id,
        amountPaise: claims.amountPaise,
        provider: "phonepe",
        paymentOrderId: parsed.merchantOrderId,
        transactionId,
      });

      return NextResponse.json({
        verified: true,
        provider: "phonepe",
        paymentOrderId: parsed.merchantOrderId,
        transactionId,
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
