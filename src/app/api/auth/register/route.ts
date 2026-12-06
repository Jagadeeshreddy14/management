import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { HttpError, setSessionCookie } from "@/lib/server/auth";
import { handleApiError } from "@/lib/server/api-helpers";
import { registerSchema } from "@/lib/validation/schemas";
import { registerUserAccount } from "@/lib/server/store-engine";

export async function GET() {
  try {
    const state = await getDatabaseState();
    return NextResponse.json({ setupRequired: state.businesses.length === 0 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = registerSchema.parse(body);

    const user = await mutateDatabaseState((state) => {
      if (state.businesses.length === 0) {
        throw new HttpError(
          503,
          "Customer registration is unavailable until an Admin sets up the shop"
        );
      }
      return registerUserAccount(state, parsed);
    });

    if (user.status === "active") {
      await setSessionCookie(user);
    }

    return NextResponse.json(
      {
        user,
        message:
          user.status === "pending_approval"
            ? "Account created and awaiting shop owner approval."
            : "Registration successful.",
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
