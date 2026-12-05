import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError, toSafeUser } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { appendAudit } from "@/lib/server/store-engine";
import { userRoleSchema } from "@/lib/validation/schemas";

const approvalActionSchema = z.object({
  userId: z.string().min(1),
  action: z.enum(["approve", "disable", "enable", "update_role"]),
  role: userRoleSchema.optional(),
  storeIds: z.array(z.string()).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = approvalActionSchema.parse(body);

    const updatedUser = await mutateDatabaseState(async (state) => {
      const actor = assertAuthorized(await getCurrentUserFromSession(state), "staff:manage");
      const target = state.users.find(
        (u) => u.id === parsed.userId && u.businessId === actor.businessId
      );
      if (!target) throw new HttpError(404, "Staff user not found");
      if (target.id === actor.id && parsed.action === "disable") {
        throw new HttpError(400, "Cannot disable your own owner account");
      }

      const now = new Date().toISOString();
      if (parsed.action === "approve") {
        target.status = "active";
        target.approvedBy = actor.id;
        target.approvedAt = now;
      } else if (parsed.action === "disable") {
        target.status = "disabled";
      } else if (parsed.action === "enable") {
        target.status = "active";
      }

      if (parsed.role) {
        target.role = parsed.role;
      }
      if (parsed.storeIds && parsed.storeIds.length > 0) {
        target.storeIds = parsed.storeIds;
        if (!parsed.storeIds.includes(target.defaultStoreId)) {
          target.defaultStoreId = parsed.storeIds[0];
        }
      }
      target.updatedAt = now;

      appendAudit(state, {
        businessId: actor.businessId,
        user: actor,
        action: `STAFF_${parsed.action.toUpperCase()}`,
        entity: "user",
        entityId: target.id,
        details: `${parsed.action} applied to ${target.name} (${target.role}, ${target.status})`,
      });

      return toSafeUser(target);
    });

    return NextResponse.json({ user: updatedUser });
  } catch (err) {
    return handleApiError(err);
  }
}
