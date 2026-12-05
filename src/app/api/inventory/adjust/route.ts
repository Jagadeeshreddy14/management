import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { stockAdjustmentSchema, stockTransferSchema } from "@/lib/validation/schemas";
import { adjustStockInState, transferStockBetweenBranches } from "@/lib/server/store-engine";

const bulkStockSchema = z.object({
  mode: z.literal("bulk"),
  storeId: z.string().min(1),
  reason: z.string().min(2).max(200).default("Bulk stock replenishment"),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
        movementType: z
          .enum(["opening", "purchase", "adjustment_in"])
          .default("purchase"),
        batchNo: z.string().optional(),
        expiryDate: z.string().optional(),
      })
    )
    .min(1)
    .max(200),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (body?.mode === "transfer") {
      const parsed = stockTransferSchema.parse(body);
      const transfer = await mutateDatabaseState(async (state) => {
        const user = assertAuthorized(
          await getCurrentUserFromSession(state),
          "inventory:transfer"
        );
        return transferStockBetweenBranches(state, user, parsed);
      });
      return NextResponse.json({ transfer });
    }

    if (body?.mode === "bulk") {
      const parsed = bulkStockSchema.parse(body);
      const updated = await mutateDatabaseState(async (state) => {
        const user = assertAuthorized(
          await getCurrentUserFromSession(state),
          "inventory:adjust"
        );
        const results = [];
        for (const item of parsed.items) {
          results.push(
            adjustStockInState(state, user, {
              storeId: parsed.storeId,
              productId: item.productId,
              movementType: item.movementType,
              quantity: item.quantity,
              reason: parsed.reason,
              batchNo: item.batchNo,
              expiryDate: item.expiryDate,
            })
          );
        }
        return results;
      });
      return NextResponse.json({ updatedCount: updated.length, updated });
    }

    const parsed = stockAdjustmentSchema.parse(body);
    const inventory = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(
        await getCurrentUserFromSession(state),
        "inventory:adjust"
      );
      return adjustStockInState(state, user, parsed);
    });

    return NextResponse.json({ inventory });
  } catch (err) {
    return handleApiError(err);
  }
}
