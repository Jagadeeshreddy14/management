import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import {
  HttpError,
  setSessionCookie,
  toSafeUser,
} from "@/lib/server/auth";
import { handleApiError } from "@/lib/server/api-helpers";
import { mutateDatabaseState } from "@/lib/server/repository";
import { authenticateGoogleUser } from "@/lib/server/store-engine";

const googleSignInSchema = z.object({
  idToken: z.string().trim().min(1).max(8192),
});

function getFirebaseErrorCode(error: unknown): string | null {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = googleSignInSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpError(400, "A valid Google sign-in token is required.");
    }

    const firebase = getFirebaseAdmin();
    if (!firebase) {
      throw new HttpError(
        503,
        "Google sign-in is not configured on this server."
      );
    }

    let decodedToken;
    try {
      decodedToken = await firebase.auth.verifyIdToken(parsed.data.idToken, true);
    } catch (error) {
      const code = getFirebaseErrorCode(error);
      if (
        code === "auth/argument-error" ||
        code === "auth/invalid-argument" ||
        code === "auth/invalid-id-token" ||
        code === "auth/id-token-expired" ||
        code === "auth/id-token-revoked" ||
        code === "auth/user-disabled"
      ) {
        throw new HttpError(401, "Google sign-in token is invalid or expired.");
      }
      throw error;
    }

    if (decodedToken.firebase?.sign_in_provider !== "google.com") {
      throw new HttpError(401, "Please authenticate with Google.");
    }
    if (!decodedToken.email || decodedToken.email_verified !== true) {
      throw new HttpError(401, "Google sign-in requires a verified email address.");
    }

    const authenticated = await mutateDatabaseState((state) => {
      const user = authenticateGoogleUser(state, decodedToken.email!);
      return {
        user: toSafeUser(user),
        sessionVersion: user.sessionVersion ?? 0,
      };
    });

    await setSessionCookie({
      ...authenticated.user,
      sessionVersion: authenticated.sessionVersion,
    });
    return NextResponse.json({ user: authenticated.user });
  } catch (error) {
    return handleApiError(error);
  }
}
