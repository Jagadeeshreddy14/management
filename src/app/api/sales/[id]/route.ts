import { NextRequest, NextResponse } from "next/server";
import { mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { appendAudit } from "@/lib/server/store-engine";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();

    const sale = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "pos:bill");
      const found = state.sales.find(
        (s) => s.id === id && s.businessId === user.businessId
      );
      if (!found) throw new HttpError(404, "Sale record not found");

      if (body?.action === "cancel_held") {
        if (found.status !== "held") {
          throw new HttpError(400, "Only held bills can be cancelled directly");
        }
        found.status = "cancelled";
        found.updatedAt = new Date().toISOString();
        appendAudit(state, {
          businessId: user.businessId,
          storeId: found.storeId,
          user,
          action: "HELD_BILL_CANCELLED",
          entity: "sale",
          entityId: found.id,
          details: `Cancelled held bill ${found.invoiceNumber}`,
        });
      }
      return found;
    });

    return NextResponse.json({ sale });
  } catch (err) {
    return handleApiError(err);
  }
}
