import { NextRequest, NextResponse } from "next/server";
import { mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { stockAdjustmentSchema, stockTransferSchema } from "@/lib/validation/schemas";
import { adjustStockInState, transferStockBetweenBranches } from "@/lib/server/store-engine";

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
