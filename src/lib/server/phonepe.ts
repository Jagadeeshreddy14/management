import { HttpError } from "@/lib/server/auth";

interface PhonePeConfig {
  clientId: string;
  clientSecret: string;
  clientVersion: string;
  apiBaseUrl: string;
  tokenUrl: string;
}

interface PhonePeTokenResponse {
  access_token?: string;
}

export interface PhonePeOrderStatus {
  state?: string;
  amount?: number;
  paymentDetails?: Array<{
    state?: string;
    transactionId?: string;
  }>;
}

export function getPhonePeConfig(): PhonePeConfig | null {
  const clientId = process.env.PHONEPE_CLIENT_ID?.trim();
  const clientSecret = process.env.PHONEPE_CLIENT_SECRET?.trim();
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) {
    throw new HttpError(503, "PhonePe client credentials are incomplete");
  }

  const sandbox = process.env.PHONEPE_ENV?.trim().toLowerCase() !== "production";
  return {
    clientId,
    clientSecret,
    clientVersion: process.env.PHONEPE_CLIENT_VERSION?.trim() || "1",
    apiBaseUrl: sandbox
      ? "https://api-preprod.phonepe.com/apis/pg-sandbox"
      : "https://api.phonepe.com/apis/pg",
    tokenUrl: sandbox
      ? "https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token"
      : "https://api.phonepe.com/apis/identity-manager/v1/oauth/token",
  };
}

async function getPhonePeAccessToken(config: PhonePeConfig): Promise<string> {
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_version: config.clientVersion,
    client_secret: config.clientSecret,
    grant_type: "client_credentials",
  });
  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = (await response.json().catch(() => ({}))) as PhonePeTokenResponse;
  if (!response.ok || !data.access_token) {
    throw new HttpError(502, "PhonePe authentication failed; check gateway credentials");
  }
  return data.access_token;
}

async function phonePeRequest<T>(
  config: PhonePeConfig,
  path: string,
  init?: RequestInit
): Promise<T> {
  const accessToken = await getPhonePeAccessToken(config);
  const response = await fetch(`${config.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `O-Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
  const data = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) {
    throw new HttpError(502, data.message || "PhonePe payment request failed");
  }
  return data;
}

export async function createPhonePeCheckout(params: {
  merchantOrderId: string;
  amountPaise: number;
  redirectUrl: string;
  message: string;
}): Promise<string> {
  const config = getPhonePeConfig();
  if (!config) throw new HttpError(503, "PhonePe is not configured");

  const data = await phonePeRequest<{ redirectUrl?: string }>(config, "/checkout/v2/pay", {
    method: "POST",
    body: JSON.stringify({
      merchantOrderId: params.merchantOrderId,
      amount: params.amountPaise,
      expireAfter: 1200,
      paymentFlow: {
        type: "PG_CHECKOUT",
        message: params.message,
        merchantUrls: { redirectUrl: params.redirectUrl },
      },
    }),
  });
  if (!data.redirectUrl) {
    throw new HttpError(502, "PhonePe did not return a checkout URL");
  }
  return data.redirectUrl;
}

export async function fetchPhonePeOrderStatus(
  merchantOrderId: string
): Promise<PhonePeOrderStatus> {
  const config = getPhonePeConfig();
  if (!config) throw new HttpError(503, "PhonePe is not configured");
  return phonePeRequest<PhonePeOrderStatus>(
    config,
    `/checkout/v2/order/${encodeURIComponent(merchantOrderId)}/status?details=true`
  );
}