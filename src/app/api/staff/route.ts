import { NextResponse } from "next/server";
import { getDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, toSafeUser } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { hasPermission } from "@/lib/rbac";

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "staff:view");
    const staff = state.users
      .filter((u) => u.businessId === user.businessId)
      .map(toSafeUser);
    const auditLogs = hasPermission(user.role, "audit:view")
      ? state.auditLogs.filter((l) => l.businessId === user.businessId).slice(0, 80)
      : [];
    const branches = state.stores.filter((s) => s.businessId === user.businessId);
    return NextResponse.json({ staff, auditLogs, branches });
  } catch (err) {
    return handleApiError(err);
  }
}
