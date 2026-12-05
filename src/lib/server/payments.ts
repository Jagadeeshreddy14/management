import crypto from "node:crypto";

function getPaymentSigningSecret(): string {
  return (
    process.env.KIRANA_SESSION_SECRET ||
    "dev-kiranapro-change-in-production-secret-key"
  );
}

export interface PaymentProofPayload {
  businessId: string;
  userId: string;
  amountPaise: number;
  provider: "razorpay" | "upi_qr";
  paymentOrderId?: string;
  transactionId: string;
  exp: number;
}

export function signPaymentProofToken(
  payload: Omit<PaymentProofPayload, "exp">
): string {
  const full: PaymentProofPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 30, // 30 minutes
  };
  const encoded = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getPaymentSigningSecret())
    .update(`pay:${encoded}`)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyPaymentProofToken(
  token: string,
  expected: {
    businessId: string;
    userId: string;
    amountPaise: number;
    provider: "razorpay" | "upi_qr";
    paymentOrderId?: string;
    transactionId: string;
  }
): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getPaymentSigningSecret())
    .update(`pay:${encoded}`)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as PaymentProofPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return false;
    return (
      parsed.businessId === expected.businessId &&
      parsed.userId === expected.userId &&
      parsed.amountPaise === expected.amountPaise &&
      parsed.provider === expected.provider &&
      parsed.transactionId === expected.transactionId &&
      (parsed.paymentOrderId || undefined) === (expected.paymentOrderId || undefined)
    );
  } catch {
    return false;
  }
}

export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret: string;
}): boolean {
  const expected = crypto
    .createHmac("sha256", params.secret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");
  const a = Buffer.from(params.signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: string;
  signature: string;
  webhookSecret: string;
}): boolean {
  const expected = crypto
    .createHmac("sha256", params.webhookSecret)
    .update(params.rawBody, "utf8")
    .digest("hex");
  const a = Buffer.from(params.signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function buildUpiPaymentUri(params: {
  upiId: string;
  businessName: string;
  amountPaise: number;
  reference: string;
  note?: string;
}): string {
  const amount = (params.amountPaise / 100).toFixed(2);
  const query = new URLSearchParams({
    pa: params.upiId,
    pn: params.businessName.slice(0, 40),
    am: amount,
    cu: "INR",
    tr: params.reference,
    tn: (params.note || `Order ${params.reference}`).slice(0, 50),
  });
  return `upi://pay?${query.toString()}`;
}
