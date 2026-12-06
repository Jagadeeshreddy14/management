import { NextResponse } from "next/server";
import { HttpError } from "@/lib/server/auth";
import { handleApiError } from "@/lib/server/api-helpers";
import { completePasswordReset } from "@/lib/server/password-reset";
import { mutateDatabaseState } from "@/lib/server/repository";
import { completePasswordResetSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    const parsed = completePasswordResetSchema.parse(await req.json());
    const completed = await mutateDatabaseState((state) =>
      completePasswordReset(state, parsed.token, parsed.password)
    );
    if (!completed) {
      throw new HttpError(400, "This password reset link is invalid or expired.");
    }
    return NextResponse.json({ message: "Password reset successfully. You can now sign in." });
  } catch (err) {
    return handleApiError(err);
  }
}
