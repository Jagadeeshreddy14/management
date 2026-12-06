import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { HttpError, setSessionCookie } from "@/lib/server/auth";
import { handleApiError } from "@/lib/server/api-helpers";
import { getStorageModeLabel, mutateDatabaseState } from "@/lib/server/repository";
import { registerUserAccount } from "@/lib/server/store-engine";
import { adminBootstrapSchema } from "@/lib/validation/schemas";

function isValidBootstrapKey(providedKey: string, expectedKey: string): boolean {
  const provided = Buffer.from(providedKey);
  const expected = Buffer.from(expectedKey);
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

export async function POST(req: NextRequest) {
  try {
    const expectedKey = process.env.ADMIN_BOOTSTRAP_KEY;
    if (!expectedKey || Buffer.byteLength(expectedKey) < 32) {
      throw new HttpError(503, "One-time Admin setup is not configured.");
    }

    const providedKey = req.headers.get("x-admin-bootstrap-key") || "";
    if (!isValidBootstrapKey(providedKey, expectedKey)) {
      throw new HttpError(401, "Invalid one-time setup key.");
    }

    const parsed = adminBootstrapSchema.parse(await req.json());
    if (process.env.NODE_ENV === "production" && getStorageModeLabel() !== "firebase") {
      throw new HttpError(
        503,
        "Persistent Firebase storage must be configured before initializing the live workspace."
      );
    }

    const user = await mutateDatabaseState((state) => {
      if (state.businesses.length > 0 || state.users.length > 0) {
        throw new HttpError(409, "The workspace has already been initialized.");
      }
      return registerUserAccount(state, { ...parsed, role: "shop_owner" });
    });

    await setSessionCookie(user);
    return NextResponse.json(
      { user, message: "Initial Admin account created successfully." },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
