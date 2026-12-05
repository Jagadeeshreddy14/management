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
  provider: "razorpay" | "phonepe" | "upi_qr";
  paymentOrderId?: string;
  transactionId: string;
  exp: number;
}

export interface PhonePeOrderClaims {
  amountPaise: number;
  createdAt: number;
}

export function createPhonePeMerchantOrderId(params: {
  businessId: string;
  userId: string;
  amountPaise: number;
}): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const amount = params.amountPaise.toString(36).toUpperCase();
  const nonce = crypto.randomBytes(6).toString("hex").toUpperCase();
  const payload = `${params.businessId}|${params.userId}|${timestamp}|${amount}|${nonce}`;
  const signature = crypto
    .createHmac("sha256", getPaymentSigningSecret())
    .update(`phonepe-order:${payload}`)
    .digest("hex")
    .slice(0, 20)
    .toUpperCase();
  return `PP-${timestamp}-${amount}-${nonce}-${signature}`;
}

export function verifyPhonePeMerchantOrderId(params: {
  merchantOrderId: string;
  businessId: string;
  userId: string;
}): PhonePeOrderClaims | null {
  const match = /^PP-([0-9A-Z]+)-([0-9A-Z]+)-([0-9A-F]{12})-([0-9A-F]{20})$/.exec(
    params.merchantOrderId
  );
  if (!match) return null;

  const [, timestampPart, amountPart, nonce, signature] = match;
  const createdAt = Number.parseInt(timestampPart, 36);
  const amountPaise = Number.parseInt(amountPart, 36);
  const age = Date.now() - createdAt;
  if (
    !Number.isSafeInteger(createdAt) ||
    !Number.isSafeInteger(amountPaise) ||
    amountPaise <= 0 ||
    age < -120_000 ||
    age > 30 * 60 * 1000
  ) {
    return null;
  }

  const payload = `${params.businessId}|${params.userId}|${timestampPart}|${amountPart}|${nonce}`;
  const expected = crypto
    .createHmac("sha256", getPaymentSigningSecret())
    .update(`phonepe-order:${payload}`)
    .digest("hex")
    .slice(0, 20)
    .toUpperCase();
  const actualBytes = Buffer.from(signature, "ascii");
  const expectedBytes = Buffer.from(expected, "ascii");
  if (!crypto.timingSafeEqual(actualBytes, expectedBytes)) return null;

  return { amountPaise, createdAt };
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
    provider: "razorpay" | "phonepe" | "upi_qr";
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
