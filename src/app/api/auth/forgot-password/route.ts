import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/server/api-helpers";
import { getApplicationOrigin } from "@/lib/server/application-origin";
import { sendPasswordResetEmail } from "@/lib/server/email";
import { issuePasswordResetToken } from "@/lib/server/password-reset";
import { mutateDatabaseState } from "@/lib/server/repository";
import { requestPasswordResetSchema } from "@/lib/validation/schemas";

const genericResponse = {
  message: "If an account exists for that email, password reset instructions will be sent.",
};

export async function POST(req: NextRequest) {
  try {
    const parsed = requestPasswordResetSchema.parse(await req.json());
    const origin = getApplicationOrigin(req.nextUrl.origin);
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
