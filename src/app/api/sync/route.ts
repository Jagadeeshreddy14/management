import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";
import { saleCreateSchema } from "@/lib/validation/schemas";
import { appendAudit, createSaleInState } from "@/lib/server/store-engine";

const batchSyncSchema = z.object({
  sales: z.array(saleCreateSchema).min(1).max(100),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = batchSyncSchema.parse(body);

    const results = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "sync:manage");
      const synced: Array<{
        idempotencyKey: string;
        saleId: string;
        invoiceNumber: string;
        duplicate: boolean;
        hasConflict: boolean;
        conflictReason?: string;
      }> = [];

      for (const item of parsed.sales) {
        const storeId = resolveStoreIdForUser(user, item.storeId, state);
        const { sale, duplicate } = createSaleInState(state, user, {
          ...item,
          storeId,
          offlineCreated: true,
        });
        synced.push({
          idempotencyKey: item.idempotencyKey,
          saleId: sale.id,
          invoiceNumber: sale.invoiceNumber,
          duplicate,
          hasConflict: Boolean(sale.syncConflict?.hasConflict),
          conflictReason: sale.syncConflict?.reason,
        });
      }
      return synced;
    });

    return NextResponse.json({ synced: results });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const saleId = typeof body?.saleId === "string" ? body.saleId : "";
    if (!saleId) throw new HttpError(400, "saleId required");

    const updated = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "inventory:adjust");
      const sale = state.sales.find(
        (s) => s.id === saleId && s.businessId === user.businessId
      );
      if (!sale || !sale.syncConflict) {
        throw new HttpError(404, "Conflict record not found");
      }
      sale.syncConflict.resolved = true;
      sale.syncConflict.resolvedAt = new Date().toISOString();
      sale.syncConflict.resolvedBy = user.name;

      appendAudit(state, {
        businessId: user.businessId,
        storeId: sale.storeId,
        user,
        action: "SYNC_CONFLICT_RESOLVED",
        entity: "sale",
        entityId: sale.id,
        details: `Marked offline stock conflict resolved for ${sale.invoiceNumber}`,
      });
      return sale;
    });

    return NextResponse.json({ sale: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
