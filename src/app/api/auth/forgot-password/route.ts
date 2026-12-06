import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/lib/server/auth";
import { handleApiError } from "@/lib/server/api-helpers";
import { sendPasswordResetEmail } from "@/lib/server/email";
import { issuePasswordResetToken } from "@/lib/server/password-reset";
import { mutateDatabaseState } from "@/lib/server/repository";
import { requestPasswordResetSchema } from "@/lib/validation/schemas";

const genericResponse = {
  message: "If an account exists for that email, password reset instructions will be sent.",
};
const DEFAULT_PRODUCTION_APP_URL = "https://management-5a38.onrender.com";

function getApplicationOrigin(req: NextRequest): string {
  const configuredUrl = process.env.APP_BASE_URL?.trim();
  const renderUrl = process.env.RENDER_EXTERNAL_URL?.trim();
  const applicationUrl =
    configuredUrl ||
    renderUrl ||
    (process.env.NODE_ENV === "production"
      ? DEFAULT_PRODUCTION_APP_URL
      : req.nextUrl.origin);
  const url = new URL(applicationUrl);
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    (process.env.NODE_ENV === "production" && url.protocol !== "https:")
  ) {
    throw new HttpError(503, "Password recovery URL is not configured correctly");
  }
  return url.origin;
}

export async function POST(req: NextRequest) {
  try {
    const parsed = requestPasswordResetSchema.parse(await req.json());
    const origin = getApplicationOrigin(req);
    const resetRequest = await mutateDatabaseState((state) =>
      issuePasswordResetToken(state, parsed.email)
    );

    if (resetRequest) {
      const resetUrl = new URL("/reset-password", origin);
      resetUrl.searchParams.set("token", resetRequest.token);
      try {
        const result = await sendPasswordResetEmail({
          toEmail: resetRequest.email,
          name: resetRequest.name,
          resetUrl: resetUrl.toString(),
        });
        if (!result.sent) {
          console.warn("Password reset email was not sent by the configured provider:", result.provider);
        }
      } catch (emailError) {
        const detail = emailError instanceof Error ? emailError.message : String(emailError);
        console.error("Password reset email dispatch failed:", detail);
      }
    }

    return NextResponse.json(genericResponse, { status: 202 });
  } catch (err) {
    return handleApiError(err);
  }
}
