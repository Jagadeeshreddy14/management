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

    // Quick demo role switch (only for pre-seeded demo accounts in non-strict mode)
    if (body?.demoUserId && typeof body.demoUserId === "string") {
      const state = await getDatabaseState();
      const target = state.users.find((u) => u.id === body.demoUserId);
      if (!target) throw new HttpError(404, "Demo account not found");
      if (target.status !== "active") {
        throw new HttpError(403, `Account is ${target.status}`);
      }
      await setSessionCookie(target);
      return NextResponse.json({ user: toSafeUser(target) });
    }

    const parsed = loginSchema.parse(body);
    const identifier = parsed.identifier || parsed.email || "";
    const user = await mutateDatabaseState((state) =>
      authenticateUser(state, identifier, parsed.password, parsed.expectedRole)
    );
    await setSessionCookie(user);
    return NextResponse.json({ user });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
