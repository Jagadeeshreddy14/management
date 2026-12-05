import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { productInputSchema } from "@/lib/validation/schemas";
import { upsertProductInState } from "@/lib/server/store-engine";

const bulkImportSchema = z.object({
  storeId: z.string().optional(),
  items: z.array(productInputSchema).min(1).max(500),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = bulkImportSchema.parse(body);

    const summary = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "products:write");
      let created = 0;
      const errors: string[] = [];

      for (const item of parsed.items) {
        try {
          upsertProductInState(state, user, {
            ...item,
            storeId: parsed.storeId || item.storeId,
          });
          created += 1;
        } catch (err) {
          errors.push(`${item.name}: ${err instanceof Error ? err.message : "Failed"}`);
        }
      }
      return { created, errors };
    });

    return NextResponse.json(summary, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
