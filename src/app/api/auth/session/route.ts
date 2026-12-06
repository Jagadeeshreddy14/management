import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import {
  clearSessionCookie,
  HttpError,
  setSessionCookie,
  toSafeUser,
} from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { loginSchema } from "@/lib/validation/schemas";
import { authenticateUser } from "@/lib/server/store-engine";
import { createSeedDatabaseState } from "@/lib/server/seed";
import { isPortalLoginRole } from "@/lib/rbac";

const DEMO_USER_IDS = new Set([
  "usr_owner_1",
  "usr_customer_1",
]);

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = await getCurrentUserFromSession(state);
    if (!user) {
      return NextResponse.json({ user: null, business: null, branches: [] });
    }
    const business = state.businesses.find((b) => b.id === user.businessId) ?? null;
    const branches = state.stores.filter((s) => s.businessId === user.businessId);
    return NextResponse.json({ user, business, branches });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (typeof body?.demoUserId === "string") {
      if (
        process.env.NODE_ENV === "production" &&
        process.env.KIRANAPRO_DEMO_MODE !== "true"
      ) {
        throw new HttpError(404, "Demo login is unavailable");
      }
      if (!DEMO_USER_IDS.has(body.demoUserId)) {
        throw new HttpError(404, "Demo account not found");
      }

      const target = await mutateDatabaseState((state) => {
        const isEmpty = Object.values(state).every(
          (collection) => Array.isArray(collection) && collection.length === 0
        );
        if (isEmpty) Object.assign(state, createSeedDatabaseState());

        const user = state.users.find((candidate) => candidate.id === body.demoUserId);
        if (!user || user.status !== "active") {
          throw new HttpError(404, "Demo account is unavailable in this workspace");
        }
        return user;
      });
      await setSessionCookie(target);
      return NextResponse.json({ user: toSafeUser(target) });
    }

    const parsed = loginSchema.parse(body);
    if (!isPortalLoginRole(parsed.expectedRole)) {
      throw new HttpError(403, "Only Admin and Customer accounts can sign in");
    }
    const identifier = parsed.identifier || parsed.email || "";
    const authenticated = await mutateDatabaseState((state) => {
      const user = authenticateUser(state, identifier, parsed.password, parsed.expectedRole);
      const account = state.users.find((candidate) => candidate.id === user.id);
      return { user, sessionVersion: account?.sessionVersion ?? 0 };
    });
    await setSessionCookie({
      ...authenticated.user,
      sessionVersion: authenticated.sessionVersion,
    });
    return NextResponse.json({ user: authenticated.user });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
